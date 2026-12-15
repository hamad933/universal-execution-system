import {createRqWorkingAnalysisBridge} from './current-working.js';
import {AnalyticalCompareHost} from '../../foundation/analytical/compare-host.js';
/**
 * RQ — Research & Quality workspace composition.
 *
 * WHAT THIS WORKSPACE IS FOR:
 *   Reconcile claims against sources. The analyst pins a source pair, reads both excerpts with
 *   their anchors, sees how each claim is supported by each source (supported / qualified /
 *   needs review / conflict), inspects provenance and revision history, and records WORKING
 *   review state with local durable working persistence — never a formal Review decision.
 *
 * OWNERSHIP / ARCHITECTURE:
 *   SHARED MECHANICS (consumed, never re-implemented): CommandRegistry, WorkspaceFoundation
 *   region()/toolbar()/menu()/status(), the pane host, the ReusableToolbarTemplate slots.
 *   SURFACE-SPECIFIC COMPOSITION + PRESENTATION (owned here): every region's information
 *   hierarchy, grouping, density, emphasis and inline styling inside the shared toolbar slot.
 *
 * MOUNT PATH:
 *   `surfaces/m0-controller-composition.ts` is writer-forbidden (hotspot register), so this
 *   module is entered from `bindRqSurface()` in this folder via a guarded deferred mount and the
 *   canonical direct hook is filed in
 *   `writer-output/W02-RESEARCH-QUALITY/SERIALIZED_HOTSPOT_REQUEST.md`.
 *
 * LANGUAGE / DIRECTION: every label is `{ar,en}`; all layout uses logical properties; technical
 * tokens are isolated with `<bdi dir="ltr">`; no direction is baked into structure.
 */
import {
  RQ_ACTION_HINT, RQ_ACTION_LABEL, RQ_ACTIONS, RQ_CONTEXT_TABS, RQ_CONTEXT_TAB_LABEL, RQ_LABELS,
  RQ_STATUS_LABEL, RQ_STATUS_TONE, RQ_VIEW_IDS, RQ_VIEW_LABEL, RQ_VIEW_SUMMARY,
  rqText, type RqActionId, type RqClaim, type RqClaimStatus, type RqContextTab, type RqLocale,
  type RqText, type RqViewId
} from '../../adapters/rq/fixtures.js';

const esc = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const L = (value: RqText, locale: RqLocale): string => esc(rqText(value, locale));
const pct = (value: number): string => `${Math.round(value * 100)}%`;
const icon = (id: string, cls = 'icon sm'): string => `<svg class="${cls}" aria-hidden="true"><use href="#i-${id}"></use></svg>`;
const token = (value: string): string => `<bdi class="rq-token" dir="ltr">${esc(value)}</bdi>`;
const providerText=(en:string,ar=en):RqText=>({en,ar});
let RQ_ACTIVITY:any[]=[];
let RQ_CLAIMS:any[]=[];
let RQ_ORDER:any[]=[];
let RQ_PROVENANCE:any[]=[];
let RQ_PROJECTS:any[]=[];
let RQ_QUEUE:any[]=[];
let RQ_QUEUE_DETAIL:Record<string,any>={};
let RQ_REFERENCES:any[]=[];
let RQ_RELATIONS:any[]=[];
let RQ_REVISIONS:any[]=[];
let RQ_SOURCES:any[]=[];
let RQ_TAGS:any[]=[];
let RQ_ACTIVE_REVIEW:any={id:'RQ-WORKING',project:'RQ',title:providerText('Source / Claim Reconciliation','مطابقة المصادر والادعاءات'),scope:providerText('Provider unavailable','المزود غير متاح'),lastLabel:providerText('Provider state','حالة المزود'),lastDate:'UNAVAILABLE'};
let RQ_REVIEW_RESULT:any={approved:{label:providerText('Provider truth state','حالة حقيقة المزود'),version:'UNAVAILABLE',state:providerText('Unavailable','غير متاح'),dateLabel:providerText('Observed','شوهد'),date:'—',byLabel:providerText('Provider','المزود'),by:providerText('Unbound','غير مربوط')},draft:{label:providerText('Working analysis result','نتيجة تحليل العمل'),version:providerText('Draft','مسودة'),state:providerText('Not a formal review','ليست مراجعة رسمية'),dateLabel:providerText('Created','أُنشئت'),date:'—',byLabel:providerText('Disposition','الوضع'),by:providerText('Working only','عمل فقط')}};
let RQ_CLAIM_LINKAGE:any={state:'EMPTY',label:providerText('Claim linkage','ارتباط الادعاء'),headline:providerText('Empty','فارغ'),detail:providerText('No provider relations are available.','لا تتوفر علاقات من المزود.')};
let RQ_REVIEW_NOTE:any={label:providerText('Working analysis boundary','حد تحليل العمل'),text:providerText('RQ records working analysis only. Formal Review authority remains outside this surface.','يسجل RQ تحليل العمل فقط. وتبقى صلاحية المراجعة الرسمية خارج هذا السطح.'),lastLabel:providerText('Provider state','حالة المزود'),lastDate:'UNAVAILABLE'};
function bindProviderPresentation(adapter:any):void{
  const model=adapter?.presentationModel?.()||{};
  RQ_ACTIVITY=Array.isArray(model.activity)?model.activity:[];RQ_CLAIMS=Array.isArray(model.claims)?model.claims:[];RQ_ORDER=Array.isArray(model.order)?model.order:[];RQ_PROVENANCE=Array.isArray(model.provenance)?model.provenance:[];RQ_PROJECTS=Array.isArray(model.projects)?model.projects:[];RQ_QUEUE=Array.isArray(model.queue)?model.queue:[];RQ_QUEUE_DETAIL=model.queueDetail||{};RQ_REFERENCES=Array.isArray(model.references)?model.references:[];RQ_RELATIONS=Array.isArray(model.relations)?model.relations:[];RQ_REVISIONS=Array.isArray(model.revisions)?model.revisions:[];RQ_SOURCES=Array.isArray(model.sources)?model.sources:[];RQ_TAGS=Array.isArray(model.tags)?model.tags:[];
  RQ_ACTIVE_REVIEW=model.activeReview||RQ_ACTIVE_REVIEW;RQ_REVIEW_RESULT=model.reviewResult||RQ_REVIEW_RESULT;RQ_CLAIM_LINKAGE=model.claimLinkage||RQ_CLAIM_LINKAGE;RQ_REVIEW_NOTE=model.reviewNote||RQ_REVIEW_NOTE;
}

/** Shared toolbar slot: the workspace view switcher only — claim actions live in the work area. */
export const RQ_TOOLBAR_ORDER: string[] = RQ_VIEW_IDS.map(id => `rq.view.${id}`);

export interface RqWorkspaceState {
  view: RqViewId;
  tagFilter: string | null;
  claimId: string;
  queueId: string;
  contextTab: RqContextTab;
  claims: RqClaim[];
  activity: any[];
  notes: RqText[];
  requests: string[];
  conflicts: string[];
  confirmed: string[];
  /** Analyst-only dispositions; never overwrite committed provider claim status. */
  workingDispositions: Record<string,'SUPPORTED'|'CONFLICT'>;
}

export function createRqWorkspaceState(): RqWorkspaceState {
  return {
    view: 'compare',
    tagFilter: null,
    claimId: RQ_CLAIMS[0]?.id || '',
    queueId: RQ_QUEUE[0]?.id || 'claim-conflicts',
    contextTab: 'overview',
    claims: RQ_CLAIMS.map(claim => ({ ...claim, support: { ...claim.support } })),
    activity: RQ_ACTIVITY.map(entry => ({ ...entry })),
    notes: [],
    requests: [],
    conflicts: [],
    confirmed: [],
    workingDispositions: {}
  };
}

const STATUS_VALUE: Record<RqClaimStatus, 'SUPPORTED' | 'QUALIFIED' | 'NEEDS_REVIEW' | 'CONFLICT'> = {
  SUPPORTED: 'SUPPORTED', QUALIFIED: 'QUALIFIED', NEEDS_REVIEW: 'NEEDS_REVIEW', CONFLICT: 'CONFLICT'
};

/* ------------------------------------------------------------------ style */

const RQ_STYLE_ID = 'rqSurfaceStyle';

const RQ_CSS = `
[data-rq-region],.rq-stage{--rq-gap:14px;--rq-pad:16px;--rq-r:11px;--rq-r-sm:8px;--rq-s1:4px;--rq-s2:8px;--rq-s3:12px;--rq-s4:16px;--rq-s5:24px;--rq-t-title:clamp(18px,1.6vw,23px);--rq-t-h2:13px;--rq-t-h3:12px;--rq-t-body:12.5px;--rq-t-meta:11px;--rq-t-micro:10px;min-width:0}
.rq-stage{padding:16px 20px 24px}
.rq-pair-choices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-block:12px}
.rq-pair-choice{display:grid;gap:5px;min-width:0;color:var(--text2);font-size:var(--rq-t-meta)}
.rq-pair-choice select{max-width:100%;width:100%;min-width:0;padding:8px 10px;border-radius:7px;color:var(--text);background:var(--surface, #152433);border:1px solid var(--line)}
@media(max-width:500px){.rq-pair-choices{grid-template-columns:minmax(0,1fr)}}
.rq-stage>.rq{display:grid;gap:var(--rq-gap);align-content:start;min-width:0;flex:0 0 auto}
.rq-eyebrow{margin:0;font:600 var(--rq-t-micro)/1.4 var(--mono);letter-spacing:.06em;color:var(--accent);text-transform:uppercase}
.rq-title{margin:4px 0 0;font-size:var(--rq-t-title);line-height:1.24;font-weight:800;letter-spacing:-.01em;color:var(--text)}
.rq-sub{margin:6px 0 0;font-size:var(--rq-t-body);line-height:1.55;color:var(--text2);max-width:88ch}
.rq-meta{margin:6px 0 0;display:flex;flex-wrap:wrap;align-items:center;gap:var(--rq-s2);font-size:var(--rq-t-meta);color:var(--text3)}
.rq-meta .rq-dot{width:3px;height:3px;border-radius:50%;background:var(--line2);flex:none}
.rq-controlrow{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--rq-s3);min-width:0}
.rq-headline{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:var(--rq-s3);min-width:0}
.rq-headline .rq-meta{margin:0}
.rq-actions{display:flex;flex-wrap:wrap;gap:6px;min-width:0}
.rq-chip{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 10px;border:1px solid rgba(56,199,255,.3);border-radius:999px;background:rgba(56,199,255,.08);color:#c5f3ff;font-size:var(--rq-t-meta);font-weight:650;cursor:pointer;white-space:nowrap;transition:background .14s,border-color .14s,color .14s}
.rq-chip:hover:not(:disabled){background:rgba(56,199,255,.2);color:#e6faff;border-color:rgba(56,199,255,.5)}
.rq-chip:active:not(:disabled){transform:translateY(1px)}
.rq-chip[data-tone=bad]{border-color:rgba(255,109,120,.34);background:var(--bads);color:#ffd5d8}
.rq-chip[data-tone=bad]:hover:not(:disabled){background:rgba(255,109,120,.22);border-color:rgba(255,109,120,.55)}
.rq-chip:disabled{opacity:.45;cursor:not-allowed}
.rq-head{display:grid;gap:0;padding-bottom:var(--rq-s3);border-bottom:1px solid var(--line);min-width:0}
.rq-truth{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px;min-width:0}
.rq-truth-chip{display:inline-flex;align-items:center;gap:5px;padding:4px 9px;border:1px solid var(--line);border-radius:999px;background:rgba(255,255,255,.025);color:var(--text3);font-size:var(--rq-t-micro);white-space:nowrap}
.rq-truth-chip[data-tone=working]{color:#c5f3ff;border-color:rgba(56,199,255,.3);background:var(--as)}
.rq-truth-chip[data-tone=warn]{color:#ffe3b6;border-color:rgba(244,189,101,.3);background:var(--warns)}
.rq-truth-chip .rq-dot{width:6px;height:6px;border-radius:50%;background:currentColor;flex:none}

.rq-block{display:grid;gap:var(--rq-s3);min-width:0}
.rq-block-head{display:flex;align-items:center;gap:var(--rq-s2);flex-wrap:wrap;min-width:0}
.rq-block-head h2{margin:0;font-size:var(--rq-t-h2);font-weight:750;color:var(--text);display:flex;align-items:center;gap:6px}
.rq-block-head h2 .rq-idx{font:600 10px var(--mono);color:var(--accent);letter-spacing:.05em}
.rq-block-note{font-size:var(--rq-t-meta);color:var(--text3);margin-inline-start:auto;display:flex;align-items:center;gap:6px;min-width:0}
.rq-block-note .rq-token{font-size:10px}

.rq-sources{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:var(--rq-gap)}
.rq-source{display:grid;gap:var(--rq-s3);min-width:0;padding:var(--rq-pad);border:1px solid var(--line);border-radius:var(--rq-r);background:linear-gradient(180deg,rgba(255,255,255,.028),rgba(255,255,255,.008))}
.rq-source-head{display:grid;grid-template-columns:34px 34px minmax(0,1fr) auto;gap:var(--rq-s3);align-items:center;min-width:0}
.rq-slot{width:34px;height:34px;display:grid;place-items:center;border-radius:9px;border:1px solid rgba(56,199,255,.34);background:var(--as);color:#c5f3ff;font:800 14px var(--ui)}
.rq-source[data-slot=B] .rq-slot{border-color:rgba(174,145,255,.36);background:rgba(174,145,255,.14);color:#d9ceff}
.rq-source-icon{width:34px;height:34px;display:grid;place-items:center;border-radius:9px;border:1px solid var(--line);background:#0b2235;color:var(--accent2)}
.rq-source[data-slot=B] .rq-source-icon{background:#1a1730;color:#c3b2ff}
.rq-source-id{min-width:0}
.rq-source-id h3{margin:0;font-size:var(--rq-t-h3);line-height:1.35;font-weight:700;color:var(--text);overflow-wrap:anywhere}
.rq-source-id p{margin:2px 0 0;font-size:var(--rq-t-meta);color:var(--text3)}
.rq-source-meta{display:flex;flex-wrap:wrap;align-items:center;gap:var(--rq-s2);font-size:var(--rq-t-meta);color:var(--text3);padding-block-end:var(--rq-s3);border-bottom:1px solid color-mix(in srgb,var(--line) 70%,transparent)}
.rq-source-meta .rq-key{color:var(--text2);font-weight:650}
.rq-token{font:600 10.5px var(--mono);direction:ltr;unicode-bidi:isolate;color:var(--text2);background:rgba(255,255,255,.04);border:1px solid var(--line);border-radius:5px;padding:1px 5px;white-space:nowrap}
.rq-linkbtn{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 7px;border:1px solid rgba(56,199,255,.26);border-radius:6px;background:rgba(56,199,255,.08);color:var(--accent2);font-size:var(--rq-t-micro);cursor:pointer}
.rq-linkbtn:hover{background:rgba(56,199,255,.16);color:#d7f6ff}
.rq-quote{position:relative;margin:0;padding:12px 34px 12px 12px;border:1px dashed color-mix(in srgb,var(--line2) 78%,transparent);border-radius:var(--rq-r-sm);background:rgba(255,255,255,.02);min-width:0}
.rq-quote p{margin:0;font-size:var(--rq-t-body);line-height:1.75;color:#d7e6f1}
.rq-quote footer{margin-top:8px;font-size:var(--rq-t-micro);color:var(--text3);display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.rq-quote-glyph{position:absolute;inset-inline-start:10px;top:6px;font-size:22px;line-height:1;color:color-mix(in srgb,var(--accent) 55%,transparent);pointer-events:none}
.rq-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border:1px solid var(--line);border-radius:999px;font-size:var(--rq-t-micro);color:var(--text3)}
.rq-badge[data-tone=ok]{color:#c1f8db;border-color:rgba(83,214,148,.28);background:var(--oks)}
.rq-badge[data-tone=warn]{color:#ffe3b6;border-color:rgba(244,189,101,.3);background:var(--warns)}
.rq-badge[data-tone=bad]{color:#ffd5d8;border-color:rgba(255,109,120,.3);background:var(--bads)}

.rq-panel{border:1px solid var(--line);border-radius:var(--rq-r);background:color-mix(in srgb,var(--surface) 92%,transparent);overflow:hidden;min-width:0}
.rq-table-wrap{overflow-x:auto;scrollbar-width:thin}
.rq-table{width:100%;border-collapse:collapse;min-width:640px}
.rq-table th,.rq-table td{text-align:start;padding:9px 12px;border-bottom:1px solid color-mix(in srgb,var(--line) 78%,transparent);vertical-align:top}
.rq-table thead th{font-size:var(--rq-t-micro);font-weight:700;color:var(--text3);background:rgba(255,255,255,.03);white-space:nowrap;position:sticky;top:0;z-index:1}
.rq-table tbody tr:last-child th,.rq-table tbody tr:last-child td{border-bottom:0}
.rq-table tbody tr[aria-selected=true]{background:rgba(56,199,255,.07);box-shadow:inset 2px 0 0 0 var(--accent)}
.rq-table tbody tr:hover{background:rgba(255,255,255,.028)}
.rq-table tbody tr[aria-selected=true]:hover{background:rgba(56,199,255,.09)}
.rq-c-select{width:34px}
.rq-radio{width:18px;height:18px;border-radius:50%;border:1.5px solid var(--line2);background:transparent;cursor:pointer;display:grid;place-items:center;padding:0}
.rq-radio:hover{border-color:var(--accent)}
.rq-radio[aria-pressed=true]{border-color:var(--accent);background:var(--accent)}
.rq-radio[aria-pressed=true]::after{content:"";width:6px;height:6px;border-radius:50%;background:#04202e}
.rq-c-claim{min-width:230px;max-width:44ch}
.rq-claim-id{display:inline-block;font:700 11px var(--mono);direction:ltr;unicode-bidi:isolate;color:var(--accent2);margin-inline-end:7px}
.rq-claim-text{font-size:var(--rq-t-body);line-height:1.6;color:var(--text)}
.rq-claim-scope{display:block;margin-top:4px;font-size:var(--rq-t-micro);color:var(--text3)}
.rq-anchor-chip{display:inline-flex;align-items:center;gap:6px;padding:3px 8px;border:1px solid var(--line);border-radius:7px;background:rgba(255,255,255,.03);cursor:pointer;color:var(--text2);font-size:var(--rq-t-meta)}
.rq-anchor-chip:hover{border-color:var(--line2);background:rgba(255,255,255,.06);color:var(--text)}
.rq-anchor-chip .rq-slotdot{width:16px;height:16px;border-radius:4px;display:grid;place-items:center;font:700 9px var(--ui);font-style:normal;background:var(--as);color:#c5f3ff;flex:none}
.rq-anchor-chip[data-slot=B] .rq-slotdot{background:rgba(174,145,255,.16);color:#d9ceff}
.rq-none{color:var(--text3);font-weight:700}
.rq-pill{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border:1px solid;border-radius:999px;font-size:var(--rq-t-meta);font-weight:650;white-space:nowrap}
.rq-pill[data-tone=ok]{color:#c1f8db;border-color:rgba(83,214,148,.3);background:var(--oks)}
.rq-pill[data-tone=warn]{color:#ffe3b6;border-color:rgba(244,189,101,.32);background:var(--warns)}
.rq-pill[data-tone=bad]{color:#ffd5d8;border-color:rgba(255,109,120,.32);background:var(--bads)}
.rq-pill[data-tone=violet]{color:#ded3ff;border-color:rgba(174,145,255,.32);background:rgba(174,145,255,.13)}
.rq-conf{display:block;margin-top:5px;font-size:var(--rq-t-micro);color:var(--text3)}
.rq-conf i{display:block;height:3px;border-radius:2px;background:var(--line);margin-top:4px;overflow:hidden;position:relative;width:56px}
.rq-conf i::after{content:"";position:absolute;inset-block:0;inset-inline-start:0;width:var(--rq-conf,50%);background:var(--accent)}
.rq-menu{width:28px;height:28px;padding:0}

.rq-result-grid{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:var(--rq-gap);align-items:stretch}
.rq-result-card{display:grid;gap:var(--rq-s2);align-content:start;padding:var(--rq-pad);border:1px solid var(--line);border-radius:var(--rq-r);background:color-mix(in srgb,var(--elev) 76%,transparent);min-width:0}
.rq-result-card[data-tone=warn]{border-color:rgba(244,189,101,.24)}
.rq-result-main{display:flex;align-items:center;gap:var(--rq-s3);flex-wrap:wrap}
.rq-version{font-size:26px;font-weight:800;letter-spacing:-.01em;color:var(--text);line-height:1}
.rq-version[data-draft=true]{color:var(--warn)}
.rq-kv{margin:0;display:grid;gap:6px}
.rq-kv>div{display:flex;align-items:baseline;gap:8px;font-size:var(--rq-t-meta)}
.rq-kv dt{color:var(--text3);flex:none}
.rq-kv dd{margin:0;color:var(--text2);min-width:0;overflow-wrap:anywhere}
.rq-result-arrow{display:grid;place-items:center;color:var(--text3);padding-inline:2px}
.rq-result-arrow .icon{width:30px;height:30px;stroke-width:1.4;opacity:.7}
[dir=rtl] .rq-result-arrow .icon{transform:scaleX(-1)}

.rq-steps{list-style:none;margin:0;padding:0;display:grid;gap:0}
.rq-timeline{list-style:none;margin:0;padding:0;display:grid}
.rq-event{display:grid;grid-template-columns:130px minmax(0,1fr);gap:var(--rq-s3);padding:10px 13px;border-bottom:1px solid color-mix(in srgb,var(--line) 70%,transparent);align-items:start}
.rq-event:last-child{border-bottom:0}
.rq-event time{font:600 10.5px/1.6 var(--mono);direction:ltr;unicode-bidi:isolate;color:var(--text3);white-space:nowrap}
.rq-event p{margin:0;font-size:var(--rq-t-body);line-height:1.6;color:var(--text2)}
.rq-event b{color:var(--text);font-weight:650;display:block;font-size:var(--rq-t-micro);margin-bottom:2px}
.rq-event[data-tone=ok]{box-shadow:inset 2px 0 0 0 rgba(83,214,148,.55)}
.rq-event[data-tone=warn]{box-shadow:inset 2px 0 0 0 rgba(244,189,101,.6)}
.rq-event[data-tone=bad]{box-shadow:inset 2px 0 0 0 rgba(255,109,120,.6)}
[dir=rtl] .rq-event[data-tone=ok]{box-shadow:inset -2px 0 0 0 rgba(83,214,148,.55)}
[dir=rtl] .rq-event[data-tone=warn]{box-shadow:inset -2px 0 0 0 rgba(244,189,101,.6)}
[dir=rtl] .rq-event[data-tone=bad]{box-shadow:inset -2px 0 0 0 rgba(255,109,120,.6)}

.rq-plainlist{list-style:none;margin:0;padding:0;display:grid}
.rq-plainlist li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:var(--rq-s3);align-items:center;padding:11px 13px;border-bottom:1px solid color-mix(in srgb,var(--line) 70%,transparent)}
.rq-plainlist li:last-child{border-bottom:0}
.rq-plainlist h4{margin:0;font-size:var(--rq-t-body);font-weight:650;color:var(--text);display:flex;gap:7px;align-items:center;flex-wrap:wrap}
.rq-plainlist p{margin:3px 0 0;font-size:var(--rq-t-meta);color:var(--text3);line-height:1.55;overflow-wrap:anywhere}

.rq-side{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--rq-s5);align-content:start;min-width:0}
.rq-scope{padding:12px;border:1px solid color-mix(in srgb,var(--line) 80%,transparent);border-radius:10px;background:linear-gradient(180deg,rgba(56,199,255,.07),rgba(56,199,255,.015))}
.rq-scope .rq-eyebrow{color:var(--accent2)}
.rq-scope-title{margin:6px 0 0;font-size:13px;font-weight:700;line-height:1.45;color:var(--text)}
.rq-scope-meta{margin:7px 0 0;font-size:var(--rq-t-micro);color:var(--text3);line-height:1.6}
.rq-scope-chips{display:flex;flex-wrap:wrap;gap:5px;margin-top:9px}
.rq-group{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;min-width:0}
.rq-group-head{display:flex;align-items:center;gap:7px;margin:0;font-size:var(--rq-t-micro);font-weight:750;color:var(--text3);letter-spacing:.04em;text-transform:none}
.rq-group-head .rq-group-count{margin-inline-start:auto;min-width:20px;height:18px;display:grid;place-items:center;padding:0 5px;border:1px solid var(--line);border-radius:5px;background:rgba(255,255,255,.03);font:600 10px var(--mono);color:var(--text3)}
.rq-list{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:minmax(0,1fr);min-inline-size:0;gap:3px}
.rq-item{width:100%;display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:9px;align-items:center;padding:8px 9px;border:1px solid transparent;border-radius:9px;background:transparent;color:inherit;text-align:start;cursor:pointer;font:inherit}
.rq-item:hover{background:rgba(255,255,255,.04);border-color:var(--line)}
.rq-item[aria-current=true]{background:linear-gradient(90deg,rgba(56,199,255,.16),rgba(56,199,255,.05));border-color:rgba(56,199,255,.34)}
[dir=rtl] .rq-item[aria-current=true]{background:linear-gradient(270deg,rgba(56,199,255,.16),rgba(56,199,255,.05))}
.rq-item-dot{width:8px;height:8px;border-radius:50%;background:var(--line2);flex:none}
.rq-item[data-state=attention] .rq-item-dot{background:var(--bad)}
.rq-item[data-state=clean] .rq-item-dot{background:var(--ok)}
.rq-item[data-state=waiting] .rq-item-dot{background:var(--warn)}
.rq-item-body{min-width:0}
.rq-item-title{display:block;font-size:var(--rq-t-body);font-weight:650;color:var(--text2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rq-item[aria-current=true] .rq-item-title{color:var(--text)}
.rq-item-meta{display:block;margin-top:2px;font-size:var(--rq-t-micro);color:var(--text3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rq-count{min-width:24px;height:22px;display:grid;place-items:center;padding:0 6px;border:1px solid var(--line);border-radius:6px;background:rgba(255,255,255,.03);font:700 10.5px var(--mono);color:var(--text2)}
.rq-count[data-tone=bad]{color:#ffd5d8;border-color:rgba(255,109,120,.32);background:var(--bads)}
.rq-count[data-tone=warn]{color:#ffe3b6;border-color:rgba(244,189,101,.3);background:var(--warns)}
.rq-count[data-tone=violet]{color:#ded3ff;border-color:rgba(174,145,255,.3);background:rgba(174,145,255,.13)}
.rq-count[data-tone=accent]{color:#c5f3ff;border-color:rgba(56,199,255,.3);background:var(--as)}
.rq-item .icon{color:var(--text3);flex:none}
.rq-footnote{margin:0;padding-top:10px;border-top:1px solid color-mix(in srgb,var(--line) 70%,transparent);font-size:var(--rq-t-micro);line-height:1.6;color:var(--text3);display:flex;gap:6px;align-items:flex-start}
.rq-footnote .icon{flex:none;margin-top:1px;color:var(--warn)}

.rq-tabs{display:flex;gap:3px;padding:3px;border:1px solid var(--line);border-radius:9px;background:#071520;overflow-x:auto;scrollbar-width:none}
.rq-tabs::-webkit-scrollbar{display:none}
.rq-tab{flex:0 0 auto;height:28px;padding:0 6px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--text3);font-size:var(--rq-t-micro);font-weight:650;cursor:pointer;white-space:nowrap}
.rq-tab:hover{background:rgba(255,255,255,.05);color:var(--text2)}
.rq-tab[aria-selected=true]{background:var(--as);border-color:rgba(56,199,255,.28);color:var(--accent2)}
.rq-ctx{display:grid;gap:0}
.rq-ctx-section{padding:13px 2px;border-bottom:1px solid color-mix(in srgb,var(--line) 72%,transparent)}
.rq-ctx-section:last-child{border-bottom:0}
.rq-ctx-section h3{margin:0 0 9px;font-size:var(--rq-t-micro);font-weight:750;color:var(--text3);display:flex;align-items:center;gap:6px;letter-spacing:.03em}
.rq-ctx-section h3 .icon{color:var(--text3)}
.rq-ctx-headline{display:flex;align-items:center;gap:8px;margin-bottom:7px}
.rq-ctx-headline strong{font-size:14px;font-weight:750;color:var(--ok)}
.rq-ctx-text{margin:0;font-size:var(--rq-t-body);line-height:1.7;color:var(--text2)}
.rq-relation{display:grid;gap:5px;padding:9px 10px;border:1px solid var(--line);border-radius:9px;background:rgba(255,255,255,.022);margin-bottom:7px}
.rq-relation:last-child{margin-bottom:0}
.rq-relation p{margin:0;font-size:var(--rq-t-body);color:var(--text2);display:flex;gap:7px;align-items:center}
.rq-ref{display:grid;gap:4px;margin-bottom:9px}
.rq-ref:last-of-type{margin-bottom:0}
.rq-ref .rq-token{justify-self:start;white-space:normal;overflow-wrap:anywhere;line-height:1.6}
.rq-ref span{font-size:var(--rq-t-micro);color:var(--text3);line-height:1.55}
.rq-chip-row{display:flex;flex-wrap:wrap;gap:6px}
.rq-tag{padding:4px 10px;border:1px solid var(--line);border-radius:999px;font-size:var(--rq-t-meta);background:rgba(255,255,255,.03);color:var(--text2);cursor:pointer}
.rq-tag:hover{border-color:var(--line2);color:var(--text)}
.rq-tag[data-tone=accent]{color:#c5f3ff;border-color:rgba(56,199,255,.28);background:var(--as)}
.rq-tag[data-tone=violet]{color:#ded3ff;border-color:rgba(174,145,255,.28);background:rgba(174,145,255,.12)}
.rq-tag[data-tone=warn]{color:#ffe3b6;border-color:rgba(244,189,101,.3);background:var(--warns)}
.rq-step{display:grid;grid-template-columns:22px minmax(0,1fr) auto;gap:10px;align-items:center;padding:9px 0;border-bottom:1px solid color-mix(in srgb,var(--line) 60%,transparent)}
.rq-step:last-child{border-bottom:0}
.rq-step-num{width:22px;height:22px;display:grid;place-items:center;border-radius:50%;border:1px solid var(--line);background:rgba(255,255,255,.03);font:600 10px var(--mono);color:var(--text3)}
.rq-step[data-state=done] .rq-step-num{border-color:rgba(83,214,148,.4);background:var(--oks);color:#c1f8db}
.rq-step[data-state=active] .rq-step-num{border-color:rgba(56,199,255,.45);background:var(--as);color:#c5f3ff}
.rq-step-label{font-size:var(--rq-t-body);color:var(--text2);min-width:0}
.rq-step[data-state=done] .rq-step-label{color:var(--text3);text-decoration:line-through;text-decoration-color:color-mix(in srgb,var(--text3) 55%,transparent)}
.rq-empty{margin:0;padding:14px;border:1px dashed var(--line2);border-radius:var(--rq-r-sm);color:var(--text3);font-size:var(--rq-t-meta);line-height:1.65}
.rq-bottom-body{display:grid;gap:8px;min-width:0}
.rq-bottom-body .rq-event{padding:8px 11px;grid-template-columns:120px minmax(0,1fr)}

/* --- inline presentation inside the shared ReusableToolbarTemplate slot --- */
#domainToolbar [data-foundation-command^="rq.view."]{border-radius:0;border-inline-end-width:0}
#domainToolbar [data-foundation-command^="rq.view."]:first-of-type{border-start-start-radius:8px;border-end-start-radius:8px}
#domainToolbar [data-foundation-command^="rq.view."]:last-of-type{border-inline-end-width:1px;border-start-end-radius:8px;border-end-end-radius:8px}
#domainToolbar [data-foundation-command^="rq.view."][aria-pressed=true]{background:var(--as);border-color:rgba(56,199,255,.34);color:#c5f3ff;box-shadow:inset 0 -2px 0 0 var(--accent)}
#domainToolbar [data-foundation-command^="rq.action."]{height:28px;font-size:11px;border-color:rgba(56,199,255,.3);background:rgba(56,199,255,.08);color:#c5f3ff}
#domainToolbar [data-foundation-command^="rq.action."]:hover:not(:disabled){background:rgba(56,199,255,.18);color:#e4faff}
#domainToolbar [data-foundation-command="rq.action.conflict"]{border-color:rgba(255,109,120,.34);background:var(--bads);color:#ffd5d8}
#domainToolbar [data-foundation-command="rq.action.conflict"]:hover:not(:disabled){background:rgba(255,109,120,.2)}
#domainToolbar [data-foundation-command^="rq.action."]:disabled{opacity:.42}
#domainToolbar [data-foundation-command^="rq.view."]{font-weight:650}
#domainToolbar [data-foundation-command^="rq."]:focus-visible{outline:2px solid var(--focus);outline-offset:2px}

@media(max-width:1180px){
  .rq-stage{padding:14px 16px 22px}
  .rq-head{grid-template-columns:minmax(0,1fr)}
  .rq-truth{justify-content:flex-start;max-width:none}
  .rq-result-grid{grid-template-columns:minmax(0,1fr)}
  .rq-result-arrow .icon{transform:rotate(90deg)}
}
@media(max-width:760px){
  .rq-stage{padding:12px 12px 20px}
  .rq-sources{grid-template-columns:minmax(0,1fr)}
  .rq-source-head{grid-template-columns:30px 30px minmax(0,1fr) auto}
  .rq-slot,.rq-source-icon{width:30px;height:30px}
  .rq-event{grid-template-columns:minmax(0,1fr);gap:4px}
  .rq-chip{max-inline-size:100%;height:auto;min-height:28px;white-space:normal;overflow-wrap:anywhere;text-align:start}
  .rq-title{font-size:19px}
}

.rq-result-grid{container-type:inline-size}
@container(max-width:230px){
 .rq-result-card{--rq-pad:9px}
 .rq-result-card .rq-kv>div{display:grid;grid-template-columns:minmax(0,1fr)}
 .rq-result-card .rq-token{white-space:normal;overflow-wrap:anywhere;word-break:break-word}
 .rq-result-card .rq-pill{white-space:normal;overflow-wrap:anywhere}
}
/* R14 QA hardening: source cards must also shrink at a 2x zoom / narrow pane. */
.rq-sources{container-type:inline-size}
@container(max-width:230px){
 .rq-source{--rq-pad:9px;--rq-s3:7px}
 .rq-source-head{grid-template-columns:24px 24px minmax(0,1fr);gap:5px}
 .rq-source-head .rq-slot,.rq-source-head .rq-source-icon{width:24px;height:24px}
 .rq-source-head .rq-source-id{grid-column:1/-1;grid-row:2}
 .rq-source-head .rq-menu{grid-column:3;grid-row:1;justify-self:end}
 .rq-source-meta .rq-token,.rq-source-id .rq-token,.rq-quote .rq-token{white-space:normal;overflow-wrap:anywhere;word-break:break-word}
 .rq-quote{padding:9px}
 .rq-quote footer{min-width:0}
 .rq-kv>div{flex-wrap:wrap}
 .rq-result-card .rq-pill{white-space:normal;overflow-wrap:anywhere}
}
/* R14 candidate, RQ-only presentation: preserve full comparison text at small CENTER widths. */
.rq-analysis-metadata>summary,.rq-reconciliation-details>summary{padding:9px 10px;cursor:pointer;font-weight:650;color:var(--text2)}.rq-analysis-metadata{margin-block-end:8px}.rq-stage[data-compare-active=true] .rq-head{display:none}.rq-stage [data-rq-shared-compare] .ac-head{padding:6px 10px;border:0;background:transparent}.rq-stage [data-rq-shared-compare] .ac-head h2{font-size:14px}.rq-stage [data-rq-shared-compare]{container-type:inline-size;--bg1:var(--panel2,#142437);--bg2:var(--panel,#1d3046);--line:var(--line,#526579)}
.rq-stage [data-rq-shared-compare].analytical-compare-host{background:var(--panel2,#142437);color:var(--text,#e5eef8);padding:10px;min-width:0}
.rq-stage [data-rq-shared-compare] .ac-kind-filter button{background:var(--panel2,#15263a);color:inherit}
.rq-stage [data-rq-shared-compare] .ac-kind-filter button[aria-pressed=true]{background:var(--as,#17445d);color:inherit}
.rq-stage [data-rq-shared-compare] .ac-diffs th{background:var(--panel2,#15263a);color:inherit}
.rq-stage [data-rq-shared-compare] .ac-filter input{background:var(--panel2,#1b2c42);color:var(--text,#e5eef8)}
.rq-stage [data-rq-shared-compare] .ac-subtle{color:var(--text2,#b6c3d1)}
.rq-stage [data-rq-shared-compare] .ac-value{direction:inherit;unicode-bidi:plaintext;text-align:start}
@container(max-width:760px){
 .rq-stage [data-rq-shared-compare] .ac-diffs-wrap{overflow:visible}
 .rq-stage [data-rq-shared-compare] .ac-diffs{display:block;width:100%;min-width:0;border-collapse:separate}
 .rq-stage [data-rq-shared-compare] .ac-diffs thead{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
 .rq-stage [data-rq-shared-compare] .ac-diffs tbody{display:grid;gap:9px;padding:7px}
 .rq-stage [data-rq-shared-compare] .ac-diffs tbody tr{display:grid;grid-template-columns:minmax(0,1fr);gap:5px;padding:9px;border:1px solid var(--line,#526579);border-radius:9px;min-width:0}
 .rq-stage [data-rq-shared-compare] .ac-diffs td{display:block;min-width:0;max-width:100%;padding:4px 6px;border:0;overflow-wrap:anywhere}
 .rq-stage [data-rq-shared-compare] .ac-diffs tbody td:nth-child(4),.rq-stage [data-rq-shared-compare] .ac-diffs tbody td:nth-child(5){padding:7px;border:1px solid var(--line,#526579);border-radius:6px;background:var(--panel2,transparent)}
 .rq-stage [data-rq-shared-compare] .ac-diffs tbody td::before{content:attr(data-label);display:block;color:var(--text2,#9caac0);font-weight:700;font-size:11px;margin-block-end:5px}
}
.rq-working-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:10px}.rq-working-grid label{display:grid;gap:5px;font-size:var(--rq-t-meta);color:var(--text2)}.rq-working-grid input,.rq-working-grid textarea{min-width:0;width:100%;box-sizing:border-box;border:1px solid var(--line);border-radius:7px;background:var(--panel2,#0b1420);color:var(--text);padding:8px;font:inherit}.rq-working-grid .rq-working-notes{grid-column:1/-1}.rq-working-grid textarea{min-height:64px;resize:vertical}[data-rq-shared-compare]{margin-top:12px;min-width:0;overflow:hidden}@media(max-width:760px){.rq-working-grid{grid-template-columns:1fr}}
@media(prefers-reduced-motion:reduce){[data-rq-region] *,.rq-stage *{transition:none!important;animation:none!important}}
`;

function ensureStyle(): void {
  if (document.getElementById(RQ_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = RQ_STYLE_ID;
  style.textContent = RQ_CSS;
  document.head.append(style);
}

/* ----------------------------------------------------------------- pieces */

function truthChips(descriptor: any = {}): string {
  const locale = currentLocale(),persistence=String(rqWorking?.state?.persistenceState||'UNAVAILABLE');
  const hasWorking=Boolean(rqWorking?.projection?.());
  const stateLabel:Record<string,RqText>={IDLE:providerText('Ready to start','جاهز للبدء'),WORKING:providerText('Working','قيد العمل'),SAVED:providerText('Saved','محفوظ'),STALE:providerText('Stale source binding','ربط مصدر متقادم'),UNAVAILABLE:providerText('Persistence unavailable','الحفظ غير متاح'),ERROR:providerText('Persistence error','خطأ في الحفظ')};
  const chips: Array<{ tone: string; label: RqText }> = [
    { tone: hasWorking?'working':'muted', label: hasWorking?RQ_LABELS.workingAnalysis:providerText('No working analysis yet','لا يوجد تحليل عمل بعد') },
    { tone: 'muted', label: RQ_LABELS.notFormalReview },
    { tone: persistence==='ERROR'?'warn':persistence==='SAVED'?'working':'muted', label: stateLabel[persistence]||stateLabel.UNAVAILABLE }
  ];
  if (descriptor.providerAdmitted === false) chips.push({ tone: 'warn', label: descriptor.epistemicState==='EMPTY'?providerText('Provider empty','المزود فارغ'):RQ_LABELS.providerUnavailable });
  if(String(descriptor.providerClassification||'')==='ACCEPTANCE_SEED_NON_PRODUCTION')chips.push({tone:'warn',label:providerText('Educational sample data','بيانات تعليمية تجريبية')});
  return `<ul class="rq-truth">${chips.map(chip =>
    `<li class="rq-truth-chip" data-tone="${chip.tone}"><span class="rq-dot" aria-hidden="true"></span>${L(chip.label, locale)}</li>`).join('')}</ul>`;
}

const RQ_CENTER_ACTION_ORDER: RqActionId[] = [...RQ_ACTIONS];

/** Action chips live in the work area (where the task happens), not in the shared toolbar slot. */
function actionsHtml(): string {
  const locale = currentLocale();
  const chips = RQ_CENTER_ACTION_ORDER.map(action => {
    const availability = commandAvailability(action);
    const state = availability === true ? { enabled: true, reason: '' } : availability === false ? {enabled:false,reason:'RQ action unavailable'} : availability;
    const tone = action === 'conflict' ? ' data-tone="bad"' : '';
    return `<button type="button" class="rq-chip" data-rq-command="rq.action.${action}"${tone}
      ${state.enabled ? '' : 'disabled aria-disabled="true"'}
      title="${esc(state.reason || rqText(RQ_ACTION_HINT[action], locale))}">${icon(action === 'conflict' ? 'warn' : action === 'requestSource' ? 'plus' : action === 'embedReview' ? 'history' : 'check')}${L(RQ_ACTION_LABEL[action], locale)}</button>`;
  }).join('');
  return `<div class="rq-controlrow">
    <div class="rq-actions" role="group" aria-label="${esc(rqText({ ar: 'إجراءات المطابقة', en: 'Reconciliation actions' }, locale))}">${chips}</div>
    ${truthChips(rqRuntime?.descriptor?.() || {})}
  </div>`;
}

function headHtml(view: RqViewId): string {
  const locale = currentLocale();
  const facts = `<p class="rq-meta"><span>${L(RQ_ACTIVE_REVIEW.scope, locale)}</span><span class="rq-dot" aria-hidden="true"></span><span>${L(RQ_ACTIVE_REVIEW.lastLabel, locale)} ${token(RQ_ACTIVE_REVIEW.lastDate)}</span></p>`;
  return `${actionsHtml()}
  <header class="rq-head">
    <div class="rq-headline">
      <p class="rq-eyebrow">${L(RQ_LABELS.activeReview, locale)} · ${token(RQ_ACTIVE_REVIEW.id)}</p>
      ${facts}
    </div>
    <h1 class="rq-title">${L(RQ_ACTIVE_REVIEW.title, locale)}</h1>
    <p class="rq-sub">${L(RQ_VIEW_SUMMARY[view], locale)}</p>
  </header>`;
}

function pinnedRef(slot: 'A'|'B'): any {
  const context=rqWorking?.projection?.()?.context||{};
  return slot==='A'?context.left:context.right;
}
function exactRecord(ref:any):any{
  if(!ref)return null;
  return (rqRuntime?.records||[]).find((row:any)=>row?.sourceId===ref.sourceId&&row?.revision===ref.revision&&row?.digest===ref.digest&&row?.locator===ref.locator)||null;
}
function sourceCardHtml(slot: 'A' | 'B'): string {
  const locale = currentLocale(),ref=pinnedRef(slot),row=exactRecord(ref);
  if(!row) return '';
  const body=Object.values(row.comparable||{}).find((value:unknown):value is {value:string}=>typeof value==='object'&&value!==null&&'value' in value&&typeof value.value==='string')?.value||row.title;
  const linked=(rqRuntime?.relations||[]).filter((rel:any)=>rel.sourceId===row.sourceId&&rel.sourceRevision===row.revision).length;
  const source={slot,id:`${row.sourceId}@${row.revision}`,title:row.title,publisher:row.publisher||'Local RQ provider',kind:providerText('Provider source revision','إصدار مصدر من المزود'),updated:row.revision,digest:String(row.digest||'').slice(0,16),excerpt:providerText(String(body),String(body))};
  return `<article class="rq-source" data-slot="${slot}">
    <header class="rq-source-head"><span class="rq-slot" aria-hidden="true">${slot}</span><span class="rq-source-icon" aria-hidden="true">${icon('book')}</span><div class="rq-source-id"><h3>${esc(source.title)}</h3><p>${esc(source.publisher)} · ${L(source.kind, locale)} · ${token(source.updated)}</p></div><button type="button" class="btn iconbtn rq-menu" data-rq-action="source-menu" data-slot="${slot}" aria-label="${esc(rqText({ ar: `إجراءات مصدر ${slot}`, en: `Actions for source ${slot}` }, locale))}" aria-haspopup="menu">${icon('more')}</button></header>
    <div class="rq-source-meta"><span class="rq-key">${esc(rqText({ ar: 'المرساة', en: 'Anchor' }, locale))}</span>${token(source.id)}<button type="button" class="rq-linkbtn" data-rq-action="open-anchor" data-anchor="${esc(source.id)}">${icon('link')}${esc(rqText({ ar: 'فتح', en: 'Open' }, locale))}</button><span class="rq-dot" aria-hidden="true"></span><span class="rq-badge">${icon('link')}${linked} ${esc(rqText({ar:'علاقات مصدر مرتبطة',en:'linked source relations'},locale))}</span><span class="rq-dot" aria-hidden="true"></span>${token(source.digest)}</div>
    <blockquote class="rq-quote"><span class="rq-quote-glyph" aria-hidden="true">&#8221;</span><p dir="auto">${L(source.excerpt, locale)}</p><footer>${esc(source.publisher)} · ${token(source.id)} · ${esc(rqText({ ar: 'مقتطف من المصدر', en: 'source excerpt' }, locale))} · ${token(source.updated)}</footer></blockquote>
  </article>`;
}

function anchorCell(anchor: string | null, slot: 'A' | 'B'): string {
  if (!anchor) return `<span class="rq-none" title="${esc(currentLocale() === 'ar' ? 'لا يوجد دعم في هذا المصدر' : 'No support in this source')}">&#8212;</span>`;
  return `<button type="button" class="rq-anchor-chip" data-slot="${slot}" data-rq-action="open-anchor" data-anchor="${esc(anchor)}"><span class="rq-slotdot" aria-hidden="true">${slot}</span>${token(anchor)}${icon('link')}</button>`;
}

function statusCell(claim: RqClaim): string {
  const locale = currentLocale();
  const status = claim.status;
  const working=rqState.workingDispositions[claim.id];
  const workingBadge=working?`<span class="rq-pill" data-tone="warn" data-rq-working-disposition="${working}">${esc(rqText({en:'Analyst draft: ',ar:'مسودة المحلل: '},locale))}${esc(rqText(RQ_STATUS_LABEL[working],locale))}</span>`:'';
  return `<span class="rq-pill" data-tone="${RQ_STATUS_TONE[status]}" data-rq-provider-status="${status}">${esc(rqText(RQ_STATUS_LABEL[status], locale))}</span>${workingBadge}
    <small class="rq-conf">${esc(rqText({ ar: 'درجة الثقة', en: 'confidence' }, locale))} ${pct(claim.confidence)}<i style="--rq-conf:${pct(claim.confidence)}" aria-hidden="true"></i></small>`;
}

export function rqClaimPairMembership(claim:any,left:any,right:any):{inPair:boolean,a:string|null,b:string|null}{
  const rels=Array.isArray(claim?.relations)?claim.relations:[];
  const match=(ref:any)=>ref?rels.find((rel:any)=>rel.sourceId===ref.sourceId&&rel.sourceRevision===ref.revision):null;
  const a=match(left),b=match(right);
  return {inPair:Boolean(a||b),a:a?.anchorLabel||null,b:b?.anchorLabel||null};
}
/** An anchor proves a relation exists, not that the relation supports a claim. */
export function rqClaimSupportEligibility(claim:any,left:any,right:any):{bothSupported:boolean;leftSupported:boolean;rightSupported:boolean}{
  const relations=Array.isArray(claim?.relations)?claim.relations:[];
  const supporting=(ref:any)=>!!ref&&relations.some((rel:any)=>rel?.sourceId===ref.sourceId&&rel?.sourceRevision===ref.revision&&rel?.relation==='SUPPORTED_BY'&&rel?.sourceTruth==='RESOLVED');
  const distinct=!!left&&!!right&&['sourceId','revision','digest','locator'].every(key=>
    typeof left[key]==='string'&&left[key].trim()&&typeof right[key]==='string'&&right[key].trim())&&
    !(left.sourceId===right.sourceId&&left.revision===right.revision&&left.digest===right.digest&&left.locator===right.locator);
  const leftSupported=supporting(left),rightSupported=distinct&&supporting(right);
  return {bothSupported:!!(distinct&&leftSupported&&rightSupported),leftSupported,rightSupported:!!rightSupported};
}
function claimPairProjection(claim:any):{inPair:boolean,a:string|null,b:string|null}{ return rqClaimPairMembership(claim,pinnedRef('A'),pinnedRef('B')); }
function filteredClaims(state: RqWorkspaceState): RqClaim[] { return state.tagFilter ? state.claims.filter(claim => claim.tags?.includes(state.tagFilter!)) : state.claims; }
function pairClaims(state: RqWorkspaceState): RqClaim[] { return filteredClaims(state).filter(claim => claimPairProjection(claim).inPair); }
const sourceOptionKey=(row:any):string=>encodeURIComponent(JSON.stringify([row.sourceId,row.revision,row.digest,row.locator]));
const availablePairSources=():any[]=>(rqRuntime?.records||[]).filter((row:any)=>
  row&&row.excluded!==true&&String(row.status||'').toUpperCase()!=='EXCLUDED'&&
  ['sourceId','revision','digest','locator'].every(key=>typeof row[key]==='string'&&row[key].trim()));
let rqSelectedSourceKeys:{A:string;B:string}={A:'',B:''};
function providerPair():any[]{
  const sources=availablePairSources();
  const chosen=(slot:'A'|'B')=>sources.find((row:any)=>sourceOptionKey(row)===rqSelectedSourceKeys[slot]);
  const a=chosen('A'),b=chosen('B');
  return a&&b&&sourceOptionKey(a)!==sourceOptionKey(b)?[a,b]:[];
}
function pairSourceSelector(slot:'A'|'B'):string{
  const locale=currentLocale(),sources=availablePairSources();
  const options=sources.map((row:any)=>`<option value="${esc(sourceOptionKey(row))}" ${rqSelectedSourceKeys[slot]===sourceOptionKey(row)?'selected':''}>${esc(String(row.title||row.sourceId))} · ${esc(String(row.sourceId))}@${esc(String(row.revision))} · ${esc(String(row.digest).slice(0,12))}</option>`).join('');
  return `<label class="rq-pair-choice">${esc(rqText({en:`Source ${slot}`,ar:`المصدر ${slot}`},locale))}<select data-rq-source-slot="${slot}" aria-label="${esc(rqText({en:`Choose exact source revision ${slot}`,ar:`اختر إصدار المصدر الدقيق ${slot}`},locale))}" ${sources.length?'':'disabled'}><option value="">${esc(rqText({en:'Select source revision',ar:'اختر إصدار المصدر'},locale))}</option>${options}</select></label>`;
}
function workingStateCopy(state:string,locale:RqLocale):string{const map:any={LOADING:{en:'Loading saved analysis',ar:'تحميل التحليل المحفوظ'},IDLE:{en:'Ready to start',ar:'جاهز للبدء'},WORKING:{en:'Unsaved working analysis',ar:'تحليل عمل غير محفوظ'},SAVED:{en:'Analysis saved',ar:'تم حفظ التحليل'},STALE:{en:'Pinned source is stale',ar:'المصدر المثبت متقادم'},UNAVAILABLE:{en:'Persistence unavailable',ar:'الحفظ غير متاح'},ERROR:{en:'Persistence error',ar:'خطأ في الحفظ'}};return rqText(map[state]||map.UNAVAILABLE,locale)}
function providerCopy(provider:any,locale:RqLocale):string{if(provider?.providerClassification==='ACCEPTANCE_SEED_NON_PRODUCTION')return rqText({en:'Educational sample data',ar:'بيانات تعليمية تجريبية'},locale);if(provider?.epistemicState==='AVAILABLE')return rqText({en:'Sources available',ar:'المصادر متاحة'},locale);if(provider?.epistemicState==='EMPTY')return rqText({en:'No source data',ar:'لا توجد بيانات مصادر'},locale);return rqText({en:'Source provider unavailable',ar:'مزود المصادر غير متاح'},locale)}
function workingAnalysisHtml():string{
  const locale=currentLocale(),working=rqWorking?.projection?.(),metadata=working?.metadata||{},state=String(rqWorking?.state?.persistenceState||'UNAVAILABLE'),pair=providerPair(),comparing=!!working?.context?.left&&!!working?.context?.right,provider=rqRuntime?.descriptor?.()||{};
  return `<section class="rq-block rq-working" data-rq-working-state="${esc(state)}" data-rq-provider-classification="${esc(String(provider.providerClassification||''))}"><div class="rq-block-head"><h2><span class="rq-idx">00</span>${esc(rqText({ar:'تحليل العمل المحفوظ',en:'Durable working analysis'},locale))}</h2><span class="rq-block-note" data-rq-working-summary>${esc(workingStateCopy(state,locale))} · ${esc(providerCopy(provider,locale))}</span></div><div class="rq-panel"><details class="rq-analysis-metadata" ${comparing?'':'open'}><summary>${esc(rqText({ar:'بيانات التحليل وملاحظاته',en:'Analysis details and notes'},locale))}</summary><div class="rq-working-grid"><label>${esc(rqText({ar:'العنوان',en:'Title'},locale))}<input data-rq-working-field="title" dir="auto" value="${esc(metadata.title||'')}"></label><label>${esc(rqText({ar:'استعلام البحث',en:'Research query'},locale))}<input data-rq-working-field="query" dir="auto" value="${esc(metadata.query||'')}"></label><label class="rq-working-notes">${esc(rqText({ar:'ملاحظات التحليل',en:'Analysis notes'},locale))}<textarea data-rq-working-field="notes" dir="auto">${esc(metadata.notes||'')}</textarea></label></div></details><div class="rq-pair-choices">${pairSourceSelector('A')}${pairSourceSelector('B')}</div><div class="rq-actions"><button type="button" class="rq-chip" data-rq-working-action="save" ${working&&rqRuntime?.persistence?'':'disabled'}>${esc(rqText({ar:'حفظ',en:'Save'},locale))}</button><button type="button" class="rq-chip" data-rq-working-action="restore" ${working&&rqRuntime?.persistence?'':'disabled'}>${esc(rqText({ar:'استعادة',en:'Restore'},locale))}</button><button type="button" class="rq-chip" data-rq-working-action="discard" ${working&&rqWorking?.state?.dirty?'':'disabled'}>${esc(rqText({ar:'تجاهل التغييرات',en:'Discard changes'},locale))}</button><button type="button" class="rq-chip" data-rq-working-action="compare" ${pair.length===2&&state!=='LOADING'?'':'disabled'}>${esc(rqText({ar:'مقارنة زوج متاح',en:'Compare available pair'},locale))}</button><button type="button" class="rq-chip" data-rq-working-action="swap-compare" ${working&&pair.length===2&&state!=='LOADING'?'':'disabled'}>${esc(rqText({ar:'عكس الاتجاه',en:'Swap direction'},locale))}</button></div><div data-rq-shared-compare></div></div></section>`;
}

// Receipt and typing updates change only the existing status/control projection,
// not the active editor DOM, selection, scroll or comparison session.
function syncWorkingStatus(){
  const panel=rqStage?.querySelector('[data-rq-working-state]');
  if(!panel||!rqWorking)return;
  const state=String(rqWorking.state.persistenceState),locale=currentLocale(),provider=rqRuntime?.descriptor?.()||{};
  panel.setAttribute('data-rq-working-state',state);
  const summary=panel.querySelector('[data-rq-working-summary]');
  if(summary)summary.textContent=workingStateCopy(state,locale)+' · '+providerCopy(provider,locale);
  const working=!!rqWorking.projection(),persistence=!!rqRuntime?.persistence;
  for(const action of ['save','restore','discard']){
    const button=panel.querySelector('button[data-rq-working-action="'+action+'"]');
    if(button instanceof HTMLButtonElement)button.disabled=action==='discard'?!(working&&persistence&&rqWorking.state.dirty):!(working&&persistence);
  }
}

function compareBody(state: RqWorkspaceState): string {
  const locale = currentLocale();
  const claims = pairClaims(state);
  const queueLabel = rqText(RQ_QUEUE_DETAIL[state.queueId]?.label || RQ_QUEUE[0]?.label || providerText('Provider queue','قائمة المزود'), locale);
  return `
  ${workingAnalysisHtml()}
  <details class="rq-reconciliation-details"><summary>${esc(rqText({ar:'دعم الادعاءات ونتيجة المطابقة',en:'Claim support and reconciliation outcome'},locale))}</summary>
  <section class="rq-block">
    <div class="rq-block-head">
      <h2><span class="rq-idx">01</span>${L(RQ_LABELS.sourcePair, locale)}</h2>
      <span class="rq-block-note">${[pinnedRef('A'),pinnedRef('B')].filter(Boolean).length} / 2 ${esc(rqText({ ar: 'مصدر مثبّت', en: 'sources pinned' }, locale))}</span>
    </div>
    <div class="rq-sources">${sourceCardHtml('A')}${sourceCardHtml('B')}${!pinnedRef('A')&&!pinnedRef('B')?`<p class="rq-empty">${esc(rqText({ar:'المصادر متاحة للاختيار. ابدأ المقارنة لتثبيت زوج دقيق؛ لم يُنشأ تحليل عمل بعد.',en:'Sources are available to select. Start a comparison to pin an exact pair; no working analysis has been created yet.'},locale))}</p>`:''}</div>
  </section>

  <section class="rq-block">
    <div class="rq-block-head">
      <h2><span class="rq-idx">02</span>${L(RQ_LABELS.claimMatching, locale)}</h2>
      <span class="rq-block-note">${esc(queueLabel)} · ${claims.length} / ${state.claims.length} ${esc(rqText({ ar: 'ادعاء', en: 'claims' }, locale))}</span>
    </div>
    <div class="rq-panel"><div class="rq-table-wrap">
      <table class="rq-table">
        <caption class="sr">${L(RQ_LABELS.claimMatching, locale)}</caption>
        <thead><tr>
          <th scope="col" class="rq-c-select"><span class="sr">${esc(rqText({ ar: 'تحديد', en: 'Select' }, locale))}</span></th>
          <th scope="col">${esc(rqText({ ar: 'الادعاء', en: 'Claim' }, locale))}</th>
          <th scope="col">${esc(rqText({ ar: 'دعم المصدر A', en: 'Source A support' }, locale))}</th>
          <th scope="col">${esc(rqText({ ar: 'دعم المصدر B', en: 'Source B support' }, locale))}</th>
          <th scope="col">${esc(rqText({ ar: 'الحالة', en: 'Status' }, locale))}</th>
          <th scope="col" class="rq-c-select"><span class="sr">${esc(rqText({ ar: 'إجراءات', en: 'Actions' }, locale))}</span></th>
        </tr></thead>
        <tbody>${claims.map(claim => { const pair=claimPairProjection(claim); return `
          <tr data-rq-claim="${esc(claim.id)}" aria-selected="${claim.id === state.claimId}">
            <td class="rq-c-select"><button type="button" class="rq-radio" data-rq-action="select-claim" data-claim="${esc(claim.id)}" aria-pressed="${claim.id === state.claimId}" aria-label="${esc(rqText({ ar: `تحديد الادعاء ${claim.id}`, en: `Select claim ${claim.id}` }, locale))}"></button></td>
            <td class="rq-c-claim"><span class="rq-claim-id">${token(claim.id)}</span><span class="rq-claim-text" dir="auto">${L(claim.text, locale)}</span></td>
            <td>${anchorCell(pair.a, 'A')}</td>
            <td>${anchorCell(pair.b, 'B')}</td>
            <td>${statusCell(claim)}</td>
            <td class="rq-c-select"><button type="button" class="btn iconbtn rq-menu" data-rq-action="claim-menu" data-claim="${esc(claim.id)}" aria-label="${esc(rqText({ ar: `إجراءات ${claim.id}`, en: `Actions for ${claim.id}` }, locale))}" aria-haspopup="menu">${icon('more')}</button></td>
          </tr>`}).join('')}
        </tbody>
      </table>
    </div></div>
  </section>

  <section class="rq-block">
    <div class="rq-block-head">
      <h2><span class="rq-idx">03</span>${L(RQ_LABELS.reviewResult, locale)}</h2>
      <span class="rq-block-note">${esc(rqText({ ar: 'المسودّة لا تُطبّق حتى يُحسم التعارض', en: 'The draft is not applied until conflicts settle' }, locale))}</span>
    </div>
    <div class="rq-result-grid">
      <article class="rq-result-card" data-tone="ok">
        <p class="rq-eyebrow">${L(RQ_REVIEW_RESULT.approved.label, locale)}</p>
        <div class="rq-result-main"><strong class="rq-version">${L(RQ_REVIEW_RESULT.approved.version,locale)}</strong><span class="rq-pill" data-tone="ok">${L(RQ_REVIEW_RESULT.approved.state, locale)}</span></div>
        <dl class="rq-kv">
          <div><dt>${L(RQ_REVIEW_RESULT.approved.dateLabel, locale)}</dt><dd>${token(RQ_REVIEW_RESULT.approved.date)}</dd></div>
          <div><dt>${L(RQ_REVIEW_RESULT.approved.byLabel, locale)}</dt><dd>${L(RQ_REVIEW_RESULT.approved.by, locale)}</dd></div>
        </dl>
      </article>
      <div class="rq-result-arrow" aria-hidden="true">${icon('chev', 'icon')}</div>
      <article class="rq-result-card" data-tone="warn">
        <p class="rq-eyebrow">${L(RQ_REVIEW_RESULT.draft.label, locale)}</p>
        <div class="rq-result-main"><strong class="rq-version" data-draft="true">${L(RQ_REVIEW_RESULT.draft.version, locale)}</strong><span class="rq-pill" data-tone="warn">${L(RQ_REVIEW_RESULT.draft.state, locale)}</span></div>
        <dl class="rq-kv">
          <div><dt>${L(RQ_REVIEW_RESULT.draft.dateLabel, locale)}</dt><dd>${token(RQ_REVIEW_RESULT.draft.date)}</dd></div>
          <div><dt>${L(RQ_REVIEW_RESULT.draft.byLabel, locale)}</dt><dd>${L(RQ_REVIEW_RESULT.draft.by, locale)}</dd></div>
        </dl>
      </article>
    </div>
  </section></details>`;
}

function claimsBody(state: RqWorkspaceState): string {
  const locale = currentLocale();
  const visibleClaims = filteredClaims(state);
  const activeFilter = state.tagFilter ? `<span data-rq-active-tag-filter="${esc(state.tagFilter)}">${esc(rqText({ar:"التصنيف",en:"Tag"},locale))}: ${token(state.tagFilter)} <button type="button" class="rq-linkbtn" data-rq-action="clear-tag">${L(RQ_LABELS.clear,locale)}</button></span>` : "";
  return `<section class="rq-block">
    <div class="rq-block-head">
      <h2><span class="rq-idx">01</span>${L(RQ_LABELS.claimRegister, locale)}</h2>
      <span class="rq-block-note">${visibleClaims.length} / ${state.claims.length} ${esc(rqText({ ar: 'ادعاء في المشروع', en: 'claims in the project' }, locale))} ${activeFilter}</span>
    </div>
    <div class="rq-panel"><div class="rq-table-wrap">
      <table class="rq-table">
        <caption class="sr">${L(RQ_LABELS.claimRegister, locale)}</caption>
        <thead><tr>
          <th scope="col" class="rq-c-select"><span class="sr">${esc(rqText({ ar: 'تحديد', en: 'Select' }, locale))}</span></th>
          <th scope="col">${esc(rqText({ ar: 'الادعاء', en: 'Claim' }, locale))}</th>
          <th scope="col">${esc(rqText({ ar: 'النطاق', en: 'Scope' }, locale))}</th>
          <th scope="col">${esc(rqText({ ar: 'الدعم', en: 'Support' }, locale))}</th>
          <th scope="col">${esc(rqText({ ar: 'الحالة', en: 'Status' }, locale))}</th>
          <th scope="col" class="rq-c-select"><span class="sr">${esc(rqText({ ar: 'إجراءات', en: 'Actions' }, locale))}</span></th>
        </tr></thead>
        <tbody>${visibleClaims.map(claim => { const pair=claimPairProjection(claim); return `
          <tr data-rq-claim="${esc(claim.id)}" aria-selected="${claim.id === state.claimId}">
            <td class="rq-c-select"><button type="button" class="rq-radio" data-rq-action="select-claim" data-claim="${esc(claim.id)}" aria-pressed="${claim.id === state.claimId}" aria-label="${esc(rqText({ ar: `تحديد الادعاء ${claim.id}`, en: `Select claim ${claim.id}` }, locale))}"></button></td>
            <td class="rq-c-claim"><span class="rq-claim-id">${token(claim.id)}</span><span class="rq-claim-text" dir="auto">${L(claim.text, locale)}</span></td>
            <td>${L(claim.scope, locale)}<small class="rq-claim-scope">${esc(claim.owner)}${pair.inPair ? ` · ${esc(rqText({ ar: 'مرتبط بزوج المطابقة', en: 'related to the reconciled pair' }, locale))}` : ''}</small></td>
            <td>${anchorCell(pair.a, 'A')} ${pair.b ? anchorCell(pair.b, 'B') : ''}</td>
            <td>${statusCell(claim)}</td>
            <td class="rq-c-select"><button type="button" class="btn iconbtn rq-menu" data-rq-action="claim-menu" data-claim="${esc(claim.id)}" aria-label="${esc(rqText({ ar: `إجراءات ${claim.id}`, en: `Actions for ${claim.id}` }, locale))}" aria-haspopup="menu">${icon('more')}</button></td>
          </tr>`}).join('')}
        </tbody>
      </table>
    </div>${visibleClaims.length === 0 ? `<p class="rq-empty" role="status" data-rq-empty-filter="true">${esc(rqText({ar: state.claims.length ? 'لا توجد ادعاءات مطابقة لهذا التصنيف.' : 'لا توجد ادعاءات في بيانات المزود الحالية.', en: state.claims.length ? 'No claims match this tag.' : 'No provider claims are available.'}, locale))}</p>` : ''}</div>
  </section>`;
}

function provenanceBody(): string {
  const locale = currentLocale();
  const tone = (state: string) => state === 'PRESENT' ? 'neutral' : 'warn';
  const label = (state: string) => state === 'PRESENT' ? { ar: 'التوثيق متاح', en: 'Provenance available' } : { ar: 'مرجع التوثيق غير متاح', en: 'No provenance reference' };
  return `<section class="rq-block"><div class="rq-block-head"><h2><span class="rq-idx">01</span>${L(RQ_LABELS.provenance, locale)}</h2><span class="rq-block-note">${RQ_PROVENANCE.length} ${esc(rqText({ ar: 'سجلات توثيق', en: 'provenance records' }, locale))}</span></div><div class="rq-panel"><div class="rq-table-wrap"><table class="rq-table"><caption class="sr">${L(RQ_LABELS.provenance, locale)}</caption><thead><tr><th scope="col">${esc(rqText({ ar: 'المرساة', en: 'Anchor' }, locale))}</th><th scope="col">${esc(rqText({ ar: 'المصدر', en: 'Source' }, locale))}</th><th scope="col">${esc(rqText({ ar: 'المؤشر', en: 'Locator' }, locale))}</th><th scope="col">${esc(rqText({ ar: 'البصمة', en: 'Digest' }, locale))}</th><th scope="col">${esc(rqText({ ar: 'حالة التوثيق', en: 'Provenance state' }, locale))}</th></tr></thead><tbody>${RQ_PROVENANCE.map(row => `<tr><td>${token(row.anchor)}</td><td dir="auto">${esc(row.source)}</td><td>${token(row.locator)}</td><td>${row.digest === '—' ? `<span class="rq-none">&#8212;</span>` : token(row.digest)}</td><td><span class="rq-pill" data-tone="${tone(row.state)}">${esc(rqText(label(row.state), locale))}</span></td></tr>`).join('')}</tbody></table></div></div><p class="rq-empty">${esc(rqText({ ar: 'وجود مرجع توثيق أو علاقة مصدر لا يعني تحققًا مستقلاً من المحتوى.', en: 'A provenance reference or source relation does not mean the content was independently verified.' }, locale))}</p></section>`;
}

function revisionBody(): string {
  const locale = currentLocale();
  const statusCopy=(state:string):RqText=>state==='SUPERSEDED'?{en:'Superseded',ar:'مستبدل'}:state==='STALE'?{en:'Stale',ar:'متقادم'}:state==='CURRENT'?{en:'Current',ar:'حالي'}:{en:'Provider status recorded',ar:'حالة المزود مسجلة'};
  const tone=(state:string)=>state==='CURRENT'?'ok':state==='STALE'||state==='SUPERSEDED'?'warn':'neutral';
  return `<section class="rq-block"><div class="rq-block-head"><h2><span class="rq-idx">01</span>${L(RQ_LABELS.revisions, locale)}</h2><span class="rq-block-note">${RQ_REVISIONS.length} ${esc(rqText({ ar: 'إصدارات مسجّلة', en: 'recorded revisions' }, locale))}</span></div><div class="rq-panel"><ul class="rq-plainlist">${RQ_REVISIONS.map(rev => `<li><div><h4>${token(rev.id)}<span class="rq-pill" data-tone="${tone(rev.state)}">${L(statusCopy(rev.state),locale)}</span></h4><p dir="auto">${L(rev.note, locale)}</p></div><div class="rq-kv"><div><dt>${esc(rqText({ar:'البصمة',en:'Digest'},locale))}</dt><dd>${token(String(rev.digest||'').slice(0,16))}</dd></div><div><dt>${esc(rqText({ar:'المؤشر',en:'Locator'},locale))}</dt><dd>${token(rev.locator||'—')}</dd></div></div></li>`).join('')}</ul></div><p class="rq-empty">${esc(rqText({ar:'تعرض هذه القائمة حالة الإصدار التي صرّح بها المزود أو علاقة الاستبدال المثبتة فقط؛ ولا تستنتج اعتمادًا أو نشرًا من ترتيب الصفوف.',en:'This list shows only provider-declared revision state or an explicit successor relation; row order never implies approval or publication.'},locale))}</p></section>`;
}

function activityStamp(entry:any,locale:RqLocale):string{return entry?.derivedSnapshot?`<span class="rq-pill" data-tone="neutral">${esc(rqText({ar:'لقطة مشتقة',en:'Derived snapshot'},locale))}</span>`:`<time datetime="${esc(String(entry.at||'').replace(' ', 'T'))}">${token(entry.at||'—')}</time>`}
function historyBody(state: RqWorkspaceState): string {
  const locale = currentLocale();
  return `<section class="rq-block"><div class="rq-block-head"><h2><span class="rq-idx">01</span>${L(RQ_LABELS.activity, locale)}</h2><span class="rq-block-note">${state.activity.length} ${esc(rqText({ ar: 'عناصر تتبّع', en: 'trace items' }, locale))}</span></div><div class="rq-panel"><ul class="rq-timeline">${state.activity.map(entry => `<li class="rq-event" data-tone="${entry.tone}" data-rq-derived-snapshot="${entry.derivedSnapshot===true}">${activityStamp(entry,locale)}<p><b>${L(entry.actor, locale)}</b><span dir="auto">${L(entry.text, locale)}</span></p></li>`).join('')}</ul></div><p class="rq-empty">${esc(rqText({ar:'العناصر الموسومة «لقطة مشتقة» تلخص الحالة الحالية ولا تمثل أحداثًا تاريخية أو أوقات وقوع.',en:'Items marked “Derived snapshot” summarize current state; they are not historical events or occurrence timestamps.'},locale))}</p></section>`;
}

function centerHtml(state: RqWorkspaceState): string {
  const body = state.view === 'compare' ? compareBody(state)
    : state.view === 'claims' ? claimsBody(state)
      : state.view === 'provenance' ? provenanceBody()
        : state.view === 'revision' ? revisionBody()
          : historyBody(state);
  return `<div class="rq">${headHtml(state.view)}${body}</div>`;
}

/* --------------------------------------------------------------- left pane */

function leftHtml(state: RqWorkspaceState): string {
  const locale = currentLocale();
  return `<div class="rq rq-side" data-rq-region="LEFT">
    <section class="rq-scope">
      <p class="rq-eyebrow">${L(RQ_LABELS.activeReview, locale)}</p>
      <p class="rq-scope-title" dir="auto">${L(RQ_ACTIVE_REVIEW.title, locale)}</p>
      <p class="rq-scope-meta">${token(RQ_ACTIVE_REVIEW.id)} · ${L(RQ_ACTIVE_REVIEW.scope, locale)}</p>
      <div class="rq-scope-chips">
        <span class="rq-truth-chip" data-tone="working"><span class="rq-dot" aria-hidden="true"></span>${L(RQ_LABELS.workingAnalysis, locale)}</span>
        <span class="rq-truth-chip" data-tone="${rqRuntime?.descriptor?.().analysisSessionPersistence==='BOUND_LOCAL_SQLITE'?'working':'warn'}"><span class="rq-dot" aria-hidden="true"></span>${L(rqRuntime?.descriptor?.().analysisSessionPersistence==='BOUND_LOCAL_SQLITE'?RQ_LABELS.saveAvailable:RQ_LABELS.saveUnavailable, locale)}</span>
      </div>
    </section>

    <nav class="rq-group" aria-label="${L(RQ_LABELS.investigations, locale)}">
      <h2 class="rq-group-head">${L(RQ_LABELS.investigations, locale)}<span class="rq-group-count">${RQ_PROJECTS.length}</span></h2>
      <ul class="rq-list">${RQ_PROJECTS.map(project => `
        <li><button type="button" class="rq-item" data-rq-action="select-project" data-project="${esc(project.id)}" data-state="${esc(project.state)}" aria-current="${project.active === true}">
          <span class="rq-item-dot" aria-hidden="true"></span>
          <span class="rq-item-body"><span class="rq-item-title" dir="auto">${L(project.name, locale)}</span><span class="rq-item-meta">${L(project.meta, locale)}</span></span>
          ${icon('chev')}
        </button></li>`).join('')}
      </ul>
    </nav>

    <nav class="rq-group" aria-label="${L(RQ_LABELS.reviewQueue, locale)}">
      <h2 class="rq-group-head">${L(RQ_LABELS.reviewQueue, locale)}<span class="rq-group-count">${RQ_QUEUE.reduce((sum, item) => sum + item.count, 0)}</span></h2>
      <ul class="rq-list">${RQ_QUEUE.map(item => `
        <li><button type="button" class="rq-item" data-rq-action="select-queue" data-queue="${esc(item.id)}" aria-current="${item.id === state.queueId}">
          <span class="rq-count" data-tone="${esc(item.tone)}">${item.count}</span>
          <span class="rq-item-body"><span class="rq-item-title" dir="auto">${L(item.label, locale)}</span><span class="rq-item-meta" dir="auto">${L(item.hint, locale)}</span></span>
          ${icon('chev')}
        </button></li>`).join('')}
      </ul>
    </nav>

    <p class="rq-footnote">${icon('lock')}<span>${L(RQ_LABELS.workingAnalysisHint, locale)}</span></p>
  </div>`;
}

/* -------------------------------------------------------------- right pane */

function contextTabPanel(state: RqWorkspaceState): string {
  const locale = currentLocale();
  const claim = state.claims.find(item => item.id === state.claimId) || state.claims[0];
  const claimPair=claim?claimPairProjection(claim):{a:null,b:null,inPair:false};

  if (state.contextTab === 'attributes' && !claim)return `<p class="rq-empty" role="status">${esc(rqText({en:'No claim is available from the current provider.',ar:'لا يوجد ادعاء متاح من المزود الحالي.'},locale))}</p>`;
  if (state.contextTab === 'attributes') {
    const rows: Array<[string, string, boolean]> = [
      [rqText({ ar: 'معرّف الادعاء', en: 'Claim id' }, locale), claim.id, true],
      [rqText({ ar: 'الحالة', en: 'Status' }, locale), rqText(RQ_STATUS_LABEL[claim.status], locale), false],
      [rqText({ ar: 'درجة الثقة', en: 'Confidence' }, locale), pct(claim.confidence), false],
      [rqText({ ar: 'النطاق', en: 'Scope' }, locale), rqText(claim.scope, locale), false],
      [rqText({ ar: 'المرساة A', en: 'Anchor A' }, locale), claimPair.a || '—', true],
      [rqText({ ar: 'المرساة B', en: 'Anchor B' }, locale), claimPair.b || '—', true],
      [rqText({ ar: 'المسؤول', en: 'Owner' }, locale), claim.owner, true],
      [rqText({ ar: 'التعارضات', en: 'Recorded conflicts' }, locale), String(state.conflicts.length), true],
      [rqText({ ar: 'طلبات المصدر', en: 'Source requests' }, locale), String(state.requests.length), true]
    ];
    return `<div class="rq-ctx">${rows.map(([key, value, technical]) => `
      <div class="rq-ctx-section"><dl class="rq-kv"><div><dt>${esc(key)}</dt><dd>${technical ? token(value) : `<span dir="auto">${esc(value)}</span>`}</dd></div></dl></div>`).join('')}</div>`;
  }

  if (state.contextTab === 'marks') {
    return `<div class="rq-ctx">
      <section class="rq-ctx-section"><h3>${icon('list')}${esc(rqText({ ar: 'علامات التصنيف', en: 'Classification marks' }, locale))}</h3>
        <div class="rq-chip-row">${RQ_TAGS.map(tag => `<button type="button" class="rq-tag" data-tone="${esc(tag.tone)}" data-rq-action="filter-tag" data-tag="${esc(tag.id)}" aria-pressed="${state.tagFilter===tag.id}">${esc(tag.id)}</button>`).join('')}</div>
      </section>
      <section class="rq-ctx-section"><h3>${icon('warn')}${esc(rqText({ ar: 'علامات الحالة', en: 'Status marks' }, locale))}</h3>
        <div class="rq-chip-row">${(['SUPPORTED', 'QUALIFIED', 'NEEDS_REVIEW', 'CONFLICT'] as RqClaimStatus[]).map(status => {
          const count = state.claims.filter(claim => claim.status === status).length;
          return `<span class="rq-pill" data-tone="${RQ_STATUS_TONE[status]}">${esc(rqText(RQ_STATUS_LABEL[status], locale))} · ${count}</span>`;
        }).join('')}</div>
      </section>
      <section class="rq-ctx-section"><h3>${icon('lock')}${esc(rqText({ ar: 'نطاق الحقيقة', en: 'Truth scope' }, locale))}</h3>
        <p class="rq-ctx-text">${L(RQ_LABELS.workingAnalysisHint, locale)}</p>
      </section>
    </div>`;
  }

  if (state.contextTab === 'order') {
    return `<div class="rq-ctx"><section class="rq-ctx-section"><h3>${icon('list')}${esc(rqText({ ar: 'خطوات المطابقة', en: 'Reconciliation steps' }, locale))}</h3>
      <ol class="rq-steps">${RQ_ORDER.map((step, index) => `
        <li class="rq-step" data-state="${esc(step.state)}">
          <span class="rq-step-num" aria-hidden="true">${step.state === 'done' ? icon('check') : index + 1}</span>
          <span class="rq-step-label" dir="auto">${L(step.label, locale)}</span>
          <span class="rq-pill" data-tone="${step.state === 'done' ? 'ok' : step.state === 'active' ? 'violet' : 'warn'}">${esc(step.state === 'done' ? rqText({ ar: 'منجز', en: 'Done' }, locale) : step.state === 'active' ? rqText({ ar: 'جارٍ', en: 'Active' }, locale) : rqText({ ar: 'لاحقًا', en: 'Pending' }, locale))}</span>
        </li>`).join('')}
      </ol>
    </section></div>`;
  }

  if (state.contextTab === 'history') {
    return `<div class="rq-ctx"><section class="rq-ctx-section"><h3>${icon('history')}${esc(rqText({ ar: 'أحدث الأحداث', en: 'Recent events' }, locale))}</h3>
      <ul class="rq-timeline">${state.activity.slice(0, 4).map(entry => `
        <li class="rq-event" data-tone="${entry.tone}" data-rq-derived-snapshot="${entry.derivedSnapshot===true}">${activityStamp(entry,locale)}<p><b>${L(entry.actor, locale)}</b><span dir="auto">${L(entry.text, locale)}</span></p></li>`).join('')}
      </ul>
    </section></div>`;
  }

  const relations = RQ_RELATIONS.map(relation => `
    <div class="rq-relation">
      <p>${icon('link')}<span dir="auto">${L(relation.label, locale)}</span></p>
      <button type="button" class="rq-linkbtn" data-rq-action="show-relation" data-relation="${esc(relation.id)}">${L(relation.action, locale)}</button>
    </div>`).join('');

  const notes = state.notes.length
    ? state.notes.map(note => `<p class="rq-ctx-text" style="margin-top:8px" dir="auto">${L(note, locale)}</p>`).join('')
    : '';

  return `<div class="rq-ctx">
    <section class="rq-ctx-section">
      <h3>${icon('check')}${L(RQ_CLAIM_LINKAGE.label, locale)}</h3>
      <div class="rq-ctx-headline" data-rq-claim-linkage-state="${esc(String(RQ_CLAIM_LINKAGE.state||''))}">${icon('shield')}<strong>${L(RQ_CLAIM_LINKAGE.headline, locale)}</strong></div>
      <p class="rq-ctx-text">${L(RQ_CLAIM_LINKAGE.detail, locale)}</p>
    </section>
    <section class="rq-ctx-section">
      <h3>${icon('link')}${esc(rqText({ ar: 'العلاقات المرتبطة', en: 'Related relations' }, locale))}</h3>
      ${relations}
    </section>
    <section class="rq-ctx-section">
      <h3>${icon('history')}${L(RQ_REVIEW_NOTE.label, locale)}</h3>
      <p class="rq-ctx-text">${L(RQ_REVIEW_NOTE.text, locale)}</p>${notes}
      <p class="rq-ctx-text" style="color:var(--text3);font-size:var(--rq-t-micro);margin-top:8px">${L(RQ_REVIEW_NOTE.lastLabel, locale)} ${token(RQ_REVIEW_NOTE.lastDate)}</p>
    </section>
    <section class="rq-ctx-section">
      <h3>${icon('code')}${esc(rqText({ ar: 'التوثيق والمراجع', en: 'Documentation & references' }, locale))}</h3>
      ${RQ_REFERENCES.map(ref => `<div class="rq-ref"><span class="rq-token" dir="ltr">${esc(ref.id)}</span><span>${L(ref.label, locale)}</span></div>`).join('')}
      <button type="button" class="rq-linkbtn" data-rq-action="open-knowledge">${icon('link')}${esc(rqText({ ar: 'فتح المعرفة الشاملة', en: 'Open knowledge base' }, locale))}</button>
    </section>
    <section class="rq-ctx-section">
      <h3>${icon('list')}${esc(rqText({ ar: 'الأدوات', en: 'Tools' }, locale))}</h3>
      <div class="rq-chip-row">${RQ_TAGS.map(tag => `<button type="button" class="rq-tag" data-tone="${esc(tag.tone)}" data-rq-action="filter-tag" data-tag="${esc(tag.id)}" aria-pressed="${state.tagFilter===tag.id}">${esc(tag.id)}</button>`).join('')}</div>
    </section>
  </div>`;
}

function rightHtml(state: RqWorkspaceState): string {
  const locale = currentLocale();
  return `<div class="rq" data-rq-region="RIGHT">
    <div class="rq-tabs" role="tablist" aria-label="${L(RQ_LABELS.context, locale)}">
      ${RQ_CONTEXT_TABS.map(tab => `<button type="button" class="rq-tab" role="tab" id="rq-tab-${tab}" aria-selected="${tab === state.contextTab}" aria-controls="rq-tabpanel" data-rq-action="context-tab" data-tab="${tab}">${L(RQ_CONTEXT_TAB_LABEL[tab], locale)}</button>`).join('')}
    </div>
    <div class="rq-tabpanel" role="tabpanel" id="rq-tabpanel" aria-labelledby="rq-tab-${state.contextTab}">${contextTabPanel(state)}</div>
  </div>`;
}

/* ------------------------------------------------------------------ bottom */

function bottomHtml(state: RqWorkspaceState): string {
  const locale = currentLocale();
  return `<div class="rq rq-bottom-body" data-rq-region="BOTTOM">
    <ul class="rq-timeline">${state.activity.slice(0, 6).map(entry => `
      <li class="rq-event" data-tone="${entry.tone}" data-rq-derived-snapshot="${entry.derivedSnapshot===true}">${activityStamp(entry,locale)}<p><b>${L(entry.actor, locale)}</b><span dir="auto">${L(entry.text, locale)}</span></p></li>`).join('')}
    </ul>
    <p class="rq-empty">${esc(rqText({ ar: 'السجل محلّي داخل جلسة المتصفح فقط؛ لا يُكتب في تتبّع تطبيقي ولا يُعدّ قرار مراجعة.', en: 'The trace is local to this browser session only; it is not written to the application trace and is not a review decision.' }, locale))}</p>
  </div>`;
}

/* -------------------------------------------------------------- controller */

let rqState: RqWorkspaceState = createRqWorkspaceState();
let rqRuntime: any = null;
let rqWorking: any = null;
let rqCompareHost: any = null;
let rqPairSwapped = false;
let rqLocale: RqLocale = 'ar';
let rqStage: HTMLElement | null = null;
let rqWorkspace: any = null;
let rqRegistry: any = null;
let rqListenerBound = false;

export function currentLocale(): RqLocale {
  return rqLocale;
}

function readLocale(): RqLocale {
  try {
    const lang = (document.documentElement.getAttribute('lang') || '').toLowerCase();
    if (lang.startsWith('en')) return 'en';
    if (lang.startsWith('ar')) return 'ar';
  } catch { /* keep last known locale */ }
  return rqLocale;
}

const RQ_COMMAND_IDS: string[] = [
  ...RQ_VIEW_IDS.map(id => `rq.view.${id}`),
  ...RQ_ACTIONS.map(id => `rq.action.${id}`)
];

/** Command labels are single strings in the registry — re-sync them on every locale change. */
function syncCommandLabels(locale: RqLocale): void {
  const map = rqRegistry?.commands;
  if (!(map instanceof Map)) return;
  RQ_VIEW_IDS.forEach(view => {
    const command = map.get(`rq.view.${view}`);
    if (command && command.owner === 'W02RqWorkspaceComposer') command.label = rqText(RQ_VIEW_LABEL[view], locale);
  });
  RQ_ACTIONS.forEach(action => {
    const command = map.get(`rq.action.${action}`);
    if (command && command.owner === 'W02RqWorkspaceComposer') command.label = rqText(RQ_ACTION_LABEL[action], locale);
  });
  const domainLabels: Record<string, RqText> = {
    'rq.search': { ar: 'بحث مصادر البحث والجودة', en: 'Search RQ sources' },
    'rq.compare': { ar: 'مقارنة إصدارات المصدر الدقيقة', en: 'Compare exact RQ revisions' },
    'rq.review': { ar: 'مراجعة التحليل الجاري', en: 'Review working analysis' },
    'rq.provenance': { ar: 'فحص سلسلة التوثيق', en: 'Inspect RQ provenance' }
  };
  Object.entries(domainLabels).forEach(([id, label]) => {
    const command = map.get(id);
    if (command) command.label = rqText(label, locale);
  });
}

function captureFocus(): string | null {
  const element = document.activeElement as HTMLElement | null;
  if (!element?.dataset) return null;
  if (element.dataset.foundationCommand) return `[data-foundation-command="${CSS.escape(element.dataset.foundationCommand)}"]`;
  if (element.dataset.rqCommand) return `[data-rq-command="${CSS.escape(element.dataset.rqCommand)}"]`;
  if (element.dataset.rqSourceSlot) return `[data-rq-source-slot="${CSS.escape(element.dataset.rqSourceSlot)}"]`;
  if (element.dataset.rqAction) {
    const parts = [`[data-rq-action="${CSS.escape(element.dataset.rqAction)}"]`];
    ['claim', 'queue', 'tab', 'project', 'tag', 'relation', 'slot', 'anchor'].forEach(key => {
      const value = (element.dataset as Record<string, string | undefined>)[key];
      if (value) parts.push(`[data-${key}="${CSS.escape(value)}"]`);
    });
    return parts.join('');
  }
  return null;
}

function restoreFocus(selector: string | null): void {
  if (!selector) return;
  try {
    const requested = document.querySelector<HTMLButtonElement>(selector);
    if (!requested) return;
    // An action can disable the control the user just activated; keep the keyboard user in the
    // same control group instead of dropping focus to <body>.
    let target = requested;
    if (target.disabled && target.parentElement) {
      const siblings = [...target.parentElement.querySelectorAll<HTMLButtonElement>('button')];
      const index = siblings.indexOf(target);
      const enabled = siblings.filter(button => !button.disabled);
      const after = siblings.slice(index + 1).find(button => !button.disabled);
      const before = siblings.slice(0, index).reverse().find(button => !button.disabled);
      target = after || before || enabled[0] || target;
      if (target.disabled) return;
    }
    target.focus({ preventScroll: true });
  } catch { /* selector was best effort */ }
}

function syncToolbar(): void {
  if (!rqWorkspace?.refreshToolbar) return;
  rqWorkspace.refreshToolbar();
  const host = document.querySelector('#domainToolbar');
  if (!host) return;
  RQ_VIEW_IDS.forEach(view => {
    const button = host.querySelector<HTMLElement>(`[data-foundation-command="rq.view.${view}"]`);
    if (button) button.setAttribute('aria-pressed', String(view === rqState.view));
  });
}

function renderCenter(): void {
  if (!rqStage) return;
  rqStage.innerHTML = centerHtml(rqState);
  const working=rqWorking?.projection?.(),host=rqStage.querySelector('[data-rq-shared-compare]');
  rqStage.dataset.compareActive=String(!!working?.context?.left&&!!working?.context?.right);
  if(host&&working?.context?.left&&working?.context?.right&&rqRuntime?.providerAdmitted&&rqCompareHost){try{rqCompareHost.mount(host,working.workingAnalysisId)}catch(error){host.innerHTML=`<p class="rq-empty">${esc(String((error as Error)?.message||error))}</p>`}}
}

function renderRegions(): void {
  if (!rqWorkspace?.region) return;
  const locale = rqLocale;
  rqWorkspace.region('LEFT', { html: leftHtml(rqState), label: rqText(RQ_LABELS.surface, locale) });
  rqWorkspace.region('RIGHT', { html: rightHtml(rqState), label: rqText(RQ_LABELS.context, locale) });
  rqWorkspace.region('BOTTOM', {
    html: bottomHtml(rqState),
    label: rqText({ ar: 'أثر المطابقة', en: 'Reconciliation trace' }, locale),
    summary: rqText({
      ar: `${rqState.activity.length} عناصر تتبّع · القرارات غير المحسومة: ${rqState.conflicts.length}`,
      en: `${rqState.activity.length} trace items · unsettled decisions: ${rqState.conflicts.length}`
    }, locale)
  });
}

// Claim selection changes context, not the identity/lifetime of the open table.
function syncClaimSelection(): void {
  rqStage?.querySelectorAll<HTMLElement>('[data-rq-action="select-claim"]').forEach(control=>{const selected=control.dataset.claim===rqState.claimId;control.setAttribute('aria-pressed',String(selected));const row=control.closest('tr');if(row){row.classList.toggle('is-selected',selected);row.setAttribute('aria-selected',String(selected));}});
  renderRegions();syncToolbar();
}

function renderAll(focusHint?: string): void {
  const disclosures=[...(rqStage?.querySelectorAll<HTMLDetailsElement>('details')||[])].map(node=>({key:node.className,open:node.open})),scrolls=[...(rqStage?.querySelectorAll<HTMLElement>('.rq-table-wrap')||[])].map(node=>[node.scrollLeft,node.scrollTop]);
  const focus = focusHint?.startsWith('rq.view.')
    ? `[data-foundation-command="${CSS.escape(focusHint)}"]`
    : focusHint?.startsWith('rq.action.')
      ? `[data-rq-command="${CSS.escape(focusHint)}"]`
      : (focusHint ?? captureFocus());
  renderCenter();
  rqStage?.querySelectorAll<HTMLDetailsElement>('details').forEach(node=>{const old=disclosures.find(row=>row.key===node.className);if(old)node.open=old.open;});rqStage?.querySelectorAll<HTMLElement>('.rq-table-wrap').forEach((node,index)=>{if(scrolls[index]){node.scrollLeft=scrolls[index][0];node.scrollTop=scrolls[index][1];}});
  renderRegions();
  syncToolbar();
  restoreFocus(focus);
}

function logActivity(text: RqText, tone: 'neutral' | 'ok' | 'warn' | 'bad'): void {
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  rqState.activity = [{ at: stamp, actor: { ar: 'أنت', en: 'You' }, text, tone }, ...rqState.activity];
}

function applyAction(action: RqActionId): void {
  const locale = rqLocale;
  const claim = rqState.claims.find(item => item.id === rqState.claimId);
  const pairSupport=claim?claimPairProjection(claim):{a:null,b:null,inPair:false};
  const availability=commandAvailability(action);
  if(availability!==true&&typeof availability==='object'&&availability.enabled===false){rqWorkspace?.status?.(availability.reason,'error');return;}
  if (action === 'requestSource') {
    rqState.requests = [...rqState.requests, rqState.claimId];
    logActivity({ ar: `طُلب مصدر ثانٍ للادعاء ${rqState.claimId}.`, en: `A second source was requested for claim ${rqState.claimId}.` }, 'neutral');
    rqWorkspace?.status?.(rqText({ ar: 'طلب المصدر مسجّل في تحليل العمل — غير مُلزم.', en: 'Source request recorded as working analysis — non-binding.' }, locale), 'info');
  } else if (action === 'embedReview') {
    rqState.notes = [...rqState.notes, {
      ar: `ملاحظة مراجعة ${rqState.claimId}: الدعم مقبول ضمن نطاق المطابقة الحالية.`,
      en: `Review note ${rqState.claimId}: support accepted within the current reconciliation scope.`
    }];
    logActivity({ ar: `أُدرجت ملاحظة مراجعة في ${rqState.claimId}.`, en: `A review note was embedded into ${rqState.claimId}.` }, 'neutral');
    rqWorkspace?.status?.(rqText({ ar: 'أُدرجت الملاحظة في السياق — مسودّة عمل فقط.', en: 'Note embedded into the context — working draft only.' }, locale), 'info');
  } else if (claim) {
    if (action === 'accept') {
      rqState.workingDispositions[claim.id]='SUPPORTED';
      logActivity({ ar: `قُبل دعم ${claim.id} ضمن المطابقة الحالية.`, en: `Support for ${claim.id} accepted within this reconciliation.` }, 'ok');
      rqWorkspace?.status?.(rqText({ ar: `قُبل دعم ${claim.id} في تحليل العمل — لا يُعدّ قرارًا رسميًا.`, en: `${claim.id} support accepted as working analysis — not a formal decision.` }, locale), 'info');
    } else if (action === 'confirm') {
      rqState.confirmed = [...new Set([...rqState.confirmed, claim.id])];
      logActivity({ ar: `صُدّقت صياغة الادعاء ${claim.id}.`, en: `Claim ${claim.id} wording confirmed.` }, 'ok');
      rqWorkspace?.status?.(rqText({ ar: `صُدّقت صياغة ${claim.id} — التصويت غير مُطبَّق.`, en: `${claim.id} wording confirmed — the vote is not applied.` }, locale), 'info');
    } else if (action === 'conflict') {
      rqState.workingDispositions[claim.id]='CONFLICT';
      rqState.conflicts = [...new Set([...rqState.conflicts, claim.id])];
      logActivity({ ar: `رُفِع تعارض في ${claim.id} بين ${pairSupport.a || '—'} و${pairSupport.b || '—'}.`, en: `Conflict raised on ${claim.id} between ${pairSupport.a || '—'} and ${pairSupport.b || '—'}.` }, 'bad');
      rqWorkspace?.status?.(rqText({ ar: `تعارض مسجّل في ${claim.id} — يبقى الإصدار المعتمد ${RQ_REVIEW_RESULT.approved.version}.`, en: `Conflict recorded on ${claim.id} — ${RQ_REVIEW_RESULT.approved.version} stays approved.` }, locale), 'info');
    }
  }
}

function commandAvailability(action: RqActionId): boolean | { enabled: boolean; code: string; reason: string } {
  const claim = rqState.claims.find(item => item.id === rqState.claimId);
  const pairSupport=claim?claimPairProjection(claim):{a:null,b:null,inPair:false};
  const base = { enabled: true, code: 'AVAILABLE', reason: '' };
  if (action === 'accept') {
    if (!claim) return { enabled: false, code: 'RQ_NO_CLAIM_SELECTED', reason: 'Select a claim first.' };
    if(rqState.workingDispositions[claim.id]==='SUPPORTED')return {enabled:false,code:'RQ_WORKING_SUPPORT_ALREADY_RECORDED',reason:`${claim.id} already has a working support disposition.`};
    const evidence=rqClaimSupportEligibility(claim,pinnedRef('A'),pinnedRef('B'));
    if(!evidence.bothSupported)return {enabled:false,code:'RQ_BOTH_EXACT_SUPPORTING_RELATIONS_REQUIRED',reason:`${claim.id} requires two exact SUPPORTED_BY relations; qualification, conflict, excluded trace or unpinned sources are not supporting evidence.`};
    return base;
  }
  if (action === 'confirm') {
    if (!claim) return { enabled: false, code: 'RQ_NO_CLAIM_SELECTED', reason: 'Select a claim first.' };
    if (rqState.confirmed.includes(claim.id)) return { enabled: false, code: 'RQ_CLAIM_ALREADY_CONFIRMED', reason: `${claim.id} is already confirmed in this working session.` };
    return base;
  }
  if (action === 'conflict') {
    if (!claim) return { enabled: false, code: 'RQ_NO_CLAIM_SELECTED', reason: 'Select a claim first.' };
    if (rqState.conflicts.includes(claim.id)) return { enabled: false, code: 'RQ_CLAIM_ALREADY_CONFLICTING', reason: `${claim.id} already carries a recorded conflict.` };
    if(!pairSupport.inPair)return {enabled:false,code:'RQ_WORKING_CONFLICT_EXACT_PAIR_REQUIRED',reason:'A linked pinned source pair is required for a working conflict.'};
    return base;
  }
  if (action === 'requestSource') {
    if (!claim) return { enabled: false, code: 'RQ_NO_CLAIM_SELECTED', reason: 'Select a claim first.' };
    if (pairSupport.a && pairSupport.b) return { enabled: false, code: 'RQ_CLAIM_ALREADY_TWO_SOURCED', reason: `${claim.id} already rests on two pinned sources.` };
    return base;
  }
  return base;
}

function bindDocumentListener(): void {
  if (rqListenerBound) return;
  rqListenerBound = true;
  document.addEventListener('click', event => {
    if (!rqStage) return;
    const target = event.target as Element | null;
    const control = target?.closest<HTMLElement>('[data-rq-action],[data-rq-command],[data-rq-working-action]');
    if (!control) return;
    // RQ's LEFT/RIGHT/BOTTOM panes are mounted by the shared workspace host,
    // outside the CENTER stage. Delegate their actions without consuming other routes.
    if (!document.contains(rqStage)||!(rqStage.contains(control)||
      control.closest('[data-rq-region="LEFT"],[data-rq-region="RIGHT"],[data-rq-region="BOTTOM"]'))) return;
    event.preventDefault();
    if(control.dataset.rqWorkingAction){
      const action=control.dataset.rqWorkingAction,pair=providerPair();
      const run=async()=>{if(action==='save'){await rqWorking?.save?.();syncWorkingStatus();return;}else if(action==='restore')await rqWorking?.restore?.();else if(action==='discard'){if(!window.confirm(rqText({ar:'تجاهل تغييرات التحليل غير المحفوظة؟',en:'Discard unsaved analysis changes?'},rqLocale)))return;await rqWorking?.discard?.();}else if((action==='compare'||action==='swap-compare')&&pair.length===2){if(action==='swap-compare')rqPairSwapped=!rqPairSwapped;const ordered=rqPairSwapped?[pair[1],pair[0]]:pair;rqWorking?.compare?.(ordered[0],ordered[1]);}renderAll();};void run();return;
    }
    if (control.dataset.rqCommand) {
      const id = control.dataset.rqCommand;
      try {
        const result = rqRegistry?.execute?.(id, { route: 'rq-work-area', invoker: control, claimId: rqState.claimId });
        if (result?.ok === false) rqWorkspace?.status?.(String(result.reason || result.code || 'Action unavailable'), 'error');
      } catch (error) { rqWorkspace?.status?.(String((error as Error)?.message || error), 'error'); }
      return;
    }
    const action = control.dataset.rqAction;
    const locale = rqLocale;
    if (action === 'select-claim') {
      rqState.claimId = control.dataset.claim || rqState.claimId;
      syncClaimSelection();
    } else if (action === 'select-queue') {
      rqState.queueId = control.dataset.queue || rqState.queueId;
      rqState.contextTab = 'overview';
      renderAll();
      const detail = RQ_QUEUE_DETAIL[rqState.queueId];
      if (detail) rqWorkspace?.status?.(rqText(detail.advice, locale), 'info');
    } else if (action === 'select-project') {
      rqWorkspace?.status?.(rqText({
        ar: 'تبديل التحقيقات غير متاح في مساحة RQ الحالية؛ لم يحدث أي انتقال.',
        en: 'Project switching is not available in this RQ workspace; no navigation occurred.'
      }, locale), 'info');
    } else if (action === 'context-tab') {
      rqState.contextTab = (control.dataset.tab as RqContextTab) || rqState.contextTab;
      renderAll();
    } else if (action === 'open-anchor') {
      const anchor=control.dataset.anchor||'';
      const slot=(['A','B'] as const).find(s=>{const pinned=pinnedRef(s);return pinned&&`${pinned.sourceId}@${pinned.revision}`===anchor&&exactRecord(pinned);});
      const card=slot?rqStage.querySelector<HTMLElement>(`.rq-source[data-slot="${slot}"]`):null;
      if(card){card.setAttribute('tabindex','-1');card.focus({preventScroll:true});card.scrollIntoView({block:'nearest'});rqWorkspace?.status?.(rqText({ar:`تم الانتقال إلى المصدر المثبت ${anchor}.`,en:`Focused pinned source ${anchor}.`},locale),'info');}
      else rqWorkspace?.status?.(rqText({ar:`تعذّر فتح ${anchor}: الإصدار الدقيق غير مثبت في المقارنة الحالية.`,en:`Cannot open ${anchor}: exact revision is not pinned in this comparison.`},locale),'error');
    } else if (action === 'source-menu') {
      const rect = control.getBoundingClientRect();
      rqWorkspace?.menu?.(RQ_TOOLBAR_ORDER.concat(['rq.provenance']), rect.left, rect.bottom + 4);
    } else if (action === 'claim-menu') {
      const rect = control.getBoundingClientRect();
      const claimId = control.dataset.claim || rqState.claimId;
      rqState.claimId = claimId;
      syncClaimSelection();
      rqWorkspace?.menu?.(['rq.action.accept', 'rq.action.confirm', 'rq.action.conflict', 'rq.action.requestSource', 'rq.action.embedReview'], rect.left, rect.bottom + 4);
    } else if (action === 'show-relation') {
      rqWorkspace?.status?.(rqText({
        ar: 'العلاقات المرتبطة تُعرض من مالك العلاقات المشترك؛ لا تُستنسخ هنا.',
        en: 'Related relations are shown by the shared relation owner; they are not duplicated here.'
      }, locale), 'info');
    } else if (action === 'filter-tag') {
      const tag = control.dataset.tag || '';
      if (!RQ_TAGS.some(entry => entry.id === tag)) {
        rqWorkspace?.status?.('RQ_TAG_NOT_IN_PROVIDER','error');
        return;
      }
      rqState.tagFilter = rqState.tagFilter === tag ? null : tag;
      rqState.view = 'claims';
      const visible = filteredClaims(rqState);
      if (!visible.some(claim => claim.id === rqState.claimId)) rqState.claimId = visible[0]?.id || '';
      renderAll('rq.view.claims');
      rqWorkspace?.status?.(rqState.tagFilter
        ? rqText({ ar: `تصفية الادعاءات حسب ${tag}: ${visible.length} من ${rqState.claims.length}.`, en: `Claims filtered by ${tag}: ${visible.length} of ${rqState.claims.length}.` }, locale)
        : rqText({ ar: 'تم مسح مرشح التصنيف.', en: 'Tag filter cleared.' }, locale), 'info');
    } else if (action === 'clear-tag') {
      rqState.tagFilter = null;
      renderAll();
    } else if (action === 'open-knowledge') {
      rqWorkspace?.status?.(rqText({ ar: 'المعرفة الشاملة تُفتح من المكتبة؛ الانتقال مملوك للواجهة العامة.', en: 'The knowledge base opens from Library; the transition is owned by the global shell.' }, locale), 'info');
    }
  }, true);
  document.addEventListener('change',event=>{
    if(!rqStage||!document.contains(rqStage))return;
    const select=event.target as HTMLSelectElement|null;
    if(!select?.dataset?.rqSourceSlot||!rqStage.contains(select))return;
    const slot=select.dataset.rqSourceSlot;
    if(slot!=='A'&&slot!=='B')return;
    const requested=String(select.value||'');
    if(requested&&!availablePairSources().some(row=>sourceOptionKey(row)===requested)){
      rqWorkspace?.status?.('RQ_SOURCE_SELECTION_STALE_OR_FORGED','error');renderAll();return;
    }
    rqSelectedSourceKeys[slot]=requested;
    rqPairSwapped=false;
    renderAll(`[data-rq-source-slot="${slot}"]`);
  },true);
  document.addEventListener('input',event=>{
    if(!rqStage||!document.contains(rqStage))return;const target=event.target as HTMLInputElement|HTMLTextAreaElement|null;if(!target?.dataset?.rqWorkingField)return;
    try{rqWorking?.update?.({[target.dataset.rqWorkingField]:target.value});syncWorkingStatus();}catch(error){rqWorkspace?.status?.(String((error as Error)?.message||error),'error')}
  },true);
}

/** Register the surface-owned commands into the shared CommandRegistry. */
export function registerRqWorkspaceCommands(registry: any): string[] {
  if (!registry?.register) return [];
  const has = (id: string) => registry.commands instanceof Map && registry.commands.has(id);
  const ids: string[] = [];
  const add = (id: string, owner: string, label: string, run: (payload: any) => unknown, available?: (payload?: any) => unknown) => {
    if (has(id)) { ids.push(id); return; }
    registry.register(id, owner, label, run, available);
    ids.push(id);
  };

  RQ_VIEW_IDS.forEach(view => {
    add(`rq.view.${view}`, 'W02RqWorkspaceComposer', rqText(RQ_VIEW_LABEL[view], rqLocale), () => {
      rqState.view = view;
      renderAll(`rq.view.${view}`);
      return { ok: true, status: 'RQ_VIEW', view, persisted: false, formalReview: false };
    });
  });

  RQ_ACTIONS.forEach(action => {
    add(`rq.action.${action}`, 'W02RqWorkspaceComposer', rqText(RQ_ACTION_LABEL[action], rqLocale), () => {
      applyAction(action);
      renderAll(`rq.action.${action}`);
      return { ok: true, status: 'RQ_WORKING_ACTION', action, persisted: false, formalReview: false, canonicalMutation: false };
    }, () => {
      const availability = commandAvailability(action);
      if (availability === true) return true;
      return availability;
    });
  });

  return ids;
}

function mountCrumbs(): void {
  const crumbs = document.querySelector('#topBanner .crumbs');
  if (!crumbs) return;
  const locale = rqLocale;
  const leaf = locale === 'ar' ? 'مراجعة المصادر والادعاءات' : 'Source & claim reconciliation';
  const area = locale === 'ar' ? RQ_LABELS.area.ar : RQ_LABELS.area.en;
  const surface = locale === 'ar' ? RQ_LABELS.surface.ar : RQ_LABELS.surface.en;
  crumbs.innerHTML = `<span>${esc(area)}</span><span aria-hidden="true">›</span><span>${esc(surface)}</span><span aria-hidden="true">›</span><bdi dir="ltr">${esc(RQ_ACTIVE_REVIEW.id)}</bdi><span class="sr">${esc(leaf)}</span>`;
}

/**
 * Compose the RQ workspace into the shared pane hosts.
 * Idempotent: safe to call again after a state or locale change.
 */
export function mountRqWorkspace(options: { stage: HTMLElement; workspace: any; registry: any; adapter?: any } ): void {
  const { stage, workspace, registry, adapter } = options;
  if (!stage || !workspace) return;
  ensureStyle();
  bindProviderPresentation(adapter);
  rqState=createRqWorkspaceState();
  rqStage = stage;
  rqWorkspace = workspace;
  rqRegistry = registry;
  rqRuntime = adapter && typeof adapter.descriptor === 'function' ? adapter : null;
  const available=availablePairSources();
  rqSelectedSourceKeys={A:available[0]?sourceOptionKey(available[0]):'',B:available[1]?sourceOptionKey(available[1]):''};
  rqPairSwapped=false;
  rqWorking = createRqWorkingAnalysisBridge({adapter,registry,workspace,refresh:()=>renderAll(),onState:syncWorkingStatus});
  rqCompareHost = adapter?.compareOwner ? new AnalyticalCompareHost(adapter.compareOwner) : null;
  rqLocale = readLocale();
  stage.classList.add('rq-stage');
  stage.dataset.rqSurface = 'rq.source-claim-reconciliation';
  if (registry) {
    registerRqWorkspaceCommands(registry);
    syncCommandLabels(rqLocale);
  }
  bindDocumentListener();
  // Language + direction are user-configurable in Settings; follow the preference seam.
  if (typeof workspace.onPreferences !== 'function' || !workspace.onPreferences.__rqWrapped) {
    const previous = typeof workspace.onPreferences === 'function' ? workspace.onPreferences : null;
    const wrapped = function (preferences: any) {
      try { previous?.(preferences); } catch { /* prior hook must not block rq refresh */ }
      refreshRqWorkspace();
    };
    wrapped.__rqWrapped = true;
    workspace.onPreferences = wrapped;
  }
  mountCrumbs();
  renderAll();
  workspace.toolbar?.(RQ_TOOLBAR_ORDER, { contextProvider: () => ({ route: 'rq-reconciliation', surface: 'rq', claimId: rqState.claimId, view: rqState.view, workingAnalysisId: RQ_ACTIVE_REVIEW.id }) });
  syncToolbar();
  void rqWorking?.initialize?.().then(()=>renderAll());
}

/** Re-render after the active language/direction preference changed. */
export function refreshRqWorkspace(): void {
  if (!rqStage || !document.contains(rqStage)) return;
  const next = readLocale();
  if (next !== rqLocale) {
    rqLocale = next;
    if (rqRegistry) syncCommandLabels(rqLocale);
  }
  mountCrumbs();
  renderAll();
  if (rqWorkspace?.refreshToolbar) rqWorkspace.refreshToolbar();
}

export function rqWorkspaceState(): RqWorkspaceState { return rqState; }
export function rqRegistryOwner(): string { return 'W02RqWorkspaceComposer'; }
export const RQ_COMPOSITION_OWNER = 'W02RqWorkspaceComposer';
export { rqRegistry as rqCommandRegistry };
