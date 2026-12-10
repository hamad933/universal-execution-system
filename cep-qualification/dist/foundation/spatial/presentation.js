import {spatialNodeIcon,renderSpatialGlyph} from './node-icons.js';
import {productText} from '../global/preferences/language-policy.js';
import {firstStrongTextDirection} from '../global/input-direction.js';
export const SPATIAL_PRESENTATION_OWNER_ID='SpatialPresentationOwner';
export const SPATIAL_PRESENTATION_CONTRACT=Object.freeze({
  id:'SpatialPresentationOwner',
  version:'1.0.0',
  owner:SPATIAL_PRESENTATION_OWNER_ID,
  compatibility:'SEMVER',
  responsibilities:Object.freeze(['canvas-shell','node-presentation','relation-presentation','selection-and-focus-state','spatial-status','reduced-motion-presentation'])
});

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const token=value=>String(value??'').replace(/[^a-zA-Z0-9_-]/g,'-');
const STYLE=`
[data-spatial-presentation-owner="SpatialPresentationOwner"]{position:relative;isolation:isolate}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-canvas{background:radial-gradient(circle at 12% 8%,color-mix(in srgb,var(--accent) 10%,transparent),transparent 34%),var(--bg,var(--bg2));border-radius:12px}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-canvas:focus-visible{outline:none;box-shadow:none}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-canvas:focus-visible ~ .spatial-readout{outline:1px solid var(--focus);outline-offset:1px}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-node-card{cursor:default}
.spatial-collection[data-selected="true"] .collection-boundary,.spatial-collection:has([data-collection-header]:focus-visible) .collection-boundary{stroke-width:3;stroke-dasharray:4 2}
.spatial-collection[data-drop-target="true"] .collection-boundary{stroke-width:4;fill-opacity:.2;stroke-dasharray:8 3}
[data-collection-header]:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-node-card .node-surface{transition:none}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-node-card:hover .node-surface{stroke:color-mix(in srgb,var(--accent) 62%,var(--line2))}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-node-card:focus-visible .node-surface{stroke:var(--accent);stroke-width:3}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-node-duplicate .node-surface{stroke-dasharray:5 3;stroke:color-mix(in srgb,var(--accent) 75%,var(--line2))}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-multi-selection-group .group-boundary{stroke:var(--accent);stroke-dasharray:6 4;stroke-width:1.5px;fill:color-mix(in srgb,var(--accent) 6%,transparent);pointer-events:none}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-multi-selection-group .group-label{font-family:var(--mono);font-size:11px;font-weight:700;fill:var(--accent);pointer-events:none}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-relation{cursor:default}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-relation .relation-line{transition:stroke-width .14s ease,stroke .14s ease}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-relation:hover .relation-line,[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-relation:focus-visible .relation-line{stroke:var(--accent);stroke-width:2.2}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-relation[aria-pressed="true"] .relation-line{stroke:var(--accent);stroke-width:3}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-relation-canvas-only .relation-line{stroke:color-mix(in srgb,var(--accent) 70%,#f59e0b);stroke-dasharray:6 3}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-relation-canvas-only .relation-label{fill:color-mix(in srgb,var(--accent) 85%,#f59e0b);font-weight:600}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-relation-canonical .relation-line{stroke-width:1.6}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-relation-related .relation-line{stroke-dasharray:7 4}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-relation-current-path .relation-line{stroke-dasharray:7 4;stroke-width:1.8}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .relation-label{paint-order:stroke;stroke:var(--bg2);stroke-width:3px;stroke-linejoin:round}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .node-icon-tile rect{fill:color-mix(in srgb,var(--accent) 12%,var(--bg,var(--bg2)));stroke:color-mix(in srgb,var(--accent) 38%,var(--line2));stroke-width:.8}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .node-icon-tile text{fill:color-mix(in srgb,var(--accent) 78%,var(--text))}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .node-icon-tile[data-kind="ku"] rect{fill:color-mix(in srgb,#10b981 18%,var(--bg,var(--bg2)));stroke:color-mix(in srgb,#10b981 55%,var(--line2))}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .node-icon-tile[data-kind="ku"] text{fill:color-mix(in srgb,#10b981 80%,var(--text))}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .node-icon-tile[data-kind="lab"] rect,[data-spatial-presentation-owner="SpatialPresentationOwner"] .node-icon-tile[data-kind="lab-module"] rect{fill:color-mix(in srgb,#a78bfa 18%,var(--bg,var(--bg2)));stroke:color-mix(in srgb,#a78bfa 55%,var(--line2))}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .node-icon-tile[data-kind="lab"] text,[data-spatial-presentation-owner="SpatialPresentationOwner"] .node-icon-tile[data-kind="lab-module"] text{fill:color-mix(in srgb,#a78bfa 82%,var(--text))}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .node-id-chip{fill:var(--text3)}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .node-title{paint-order:stroke;stroke:var(--bg2);stroke-width:2.5px;stroke-linejoin:round}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .node-secondary-line{opacity:.92}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .node-progress-track{fill:color-mix(in srgb,var(--line2) 70%,transparent)}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .node-progress-fill{fill:color-mix(in srgb,var(--accent) 75%,#10b981)}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .node-tag rect{fill:color-mix(in srgb,var(--accent) 10%,var(--bg,var(--bg2)));stroke:color-mix(in srgb,var(--accent) 35%,var(--line2));stroke-width:.7}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .node-tag text{fill:var(--text3)}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-readout{backdrop-filter:blur(8px)}
/* closure R-05/D-08: logical placement + container direction (removes baked left:14px/direction:ltr from foundation/extensions.css; 0-4-0 specificity outranks .foundation-stage/.ent-canvas/[dir] overrides). */
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-canvas ~ .spatial-readout[data-spatial-readout]{left:auto;right:auto;inset-inline-start:14px;inset-inline-end:auto;direction:inherit}
/* closure R-05/F-SH1-02: labels capture their full bbox (glyph gaps included); cross-edge interception is rescued by the host dblclick/pointerdown capture in mountSpatialPresentation. */
[data-spatial-presentation-owner="SpatialPresentationOwner"] .relation-label{pointer-events:bounding-box}
[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-relation[aria-pressed="true"]>.relation-line{stroke:var(--accent);stroke-width:3px}
@media (prefers-reduced-motion:reduce){[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-node-card .node-surface,[data-spatial-presentation-owner="SpatialPresentationOwner"] .spatial-relation .relation-line{transition:none}}
`;

export function mountSpatialPresentation(host){
  host.dataset.spatialPresentationOwner=SPATIAL_PRESENTATION_OWNER_ID;
  host.dataset.spatialPresentationContract=SPATIAL_PRESENTATION_CONTRACT.version;
  /* closure R-05/F-SH1-02: a later edge's 18px hit-target can paint over an earlier label (paint order cannot be fixed from inside one edge group). Capture-phase pointerdown/dblclick rescue: when the topmost target is an edge's hit area but the pointer sits inside a different relation label's bbox, the event is re-dispatched on that label so the label route wins (dblclick -> relation.edit composer). Guarded by a dataset flag; event listener only, no observer. */
  if(host.dataset.spatialLabelRescue!=='bound'){
    host.dataset.spatialLabelRescue='bound';
    const labelAt=(x,y,exceptGroup)=>{
      for(const label of host.querySelectorAll('[data-relation-label]')){
        if(label.closest('[data-edge]')===exceptGroup)continue;
        const view=label.ownerDocument.defaultView;
        const style=view?.getComputedStyle?.(label);
        if(style&&(style.visibility==='hidden'||style.display==='none'))continue;
        const rect=label.getBoundingClientRect();
        if(rect.width>0&&rect.height>0&&x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom)return label;
      }
      return null;
    };
    const rescue=(event,kind)=>{
      const target=event.target;
      if(!target||typeof target.closest!=='function')return;
      if(target.closest('[data-relation-label]'))return;
      const group=target.closest('[data-edge]');
      if(!group)return;
      const label=labelAt(event.clientX,event.clientY,group);
      if(!label)return;
      event.stopPropagation();event.preventDefault();
      label.dispatchEvent(new MouseEvent(kind,{bubbles:true,composed:true,cancelable:true,clientX:event.clientX,clientY:event.clientY,button:event.button||0,buttons:event.buttons||0,detail:event.detail||1}));
    };
    host.addEventListener('pointerdown',event=>{if(event.button===0)rescue(event,'pointerdown')},true);
    host.addEventListener('dblclick',event=>rescue(event,'dblclick'),true);
  }
  if(!host.querySelector('style[data-spatial-presentation-style]')){
    const style=document.createElement('style');
    style.dataset.spatialPresentationStyle=SPATIAL_PRESENTATION_OWNER_ID;
    style.textContent=STYLE;
    host.prepend(style);
  }
  return SPATIAL_PRESENTATION_CONTRACT;
}

export function spatialShellMarkup(instanceId){
  const id=token(instanceId);
  return `<svg class="spatial-canvas" data-spatial-instance="${id}" tabindex="0" role="group" aria-label="Spatial workspace" aria-describedby="${id}-spatial-help" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown Control+ArrowLeft Control+ArrowRight Control+ArrowUp Control+ArrowDown Shift+F10 F2 Shift+R Escape" xmlns="http://www.w3.org/2000/svg"></svg><p id="${id}-spatial-help" class="spatial-accessible-help" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0">Arrow keys move spatial focus. Shift extends selection. Alt pans. Control or Command moves selected objects. F2 edits the focused relation. Shift R reverses an editable relation. Shift F10 opens context actions. Escape cancels the active spatial gesture or clears selection.</p><div class="spatial-readout" data-spatial-readout aria-live="polite" aria-atomic="true"></div><div class="spatial-accessible-nav" role="listbox" aria-label="Spatial object navigator" aria-multiselectable="true" tabindex="0" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0"></div><svg class="minimap" aria-label="Map overview" role="img"></svg><button type="button" class="minimap-fit" data-spatial-minimap-fit aria-label="Fit spatial view">↙</button>`;
}

export function spatialRelationGeometry(source,target){
  const dx=target.x-source.x,dy=target.y-source.y,horizontal=Math.abs(dx)>=Math.abs(dy),sign=(horizontal?dx:dy)>=0?1:-1;
  let ax=source.x+66,ay=source.y+31,bx=target.x+66,by=target.y+31,d,labelX,labelY;
  if(source.id===target.id||(Math.abs(dx)<1&&Math.abs(dy)<1)){
    ax=source.x+132;ay=source.y+24;bx=target.x+92;by=target.y;
    d=`M ${ax} ${ay} C ${ax+72} ${ay-88}, ${bx} ${by-88}, ${bx} ${by}`;labelX=ax+24;labelY=by-48;
  }else{
    if(horizontal){ax+=66*sign;bx-=66*sign;}else{ay+=31*sign;by-=31*sign;}
    const bend=Math.max(28,Math.min(160,(horizontal?Math.abs(bx-ax):Math.abs(by-ay))*.45));
    const c1x=ax+(horizontal?bend*sign:0),c1y=ay+(horizontal?0:bend*sign),c2x=bx-(horizontal?bend*sign:0),c2y=by-(horizontal?0:bend*sign);
    d=`M ${ax} ${ay} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${bx} ${by}`;labelX=(ax+3*c1x+3*c2x+bx)/8;labelY=(ay+3*c1y+3*c2y+by)/8-8;
  }
  return {d,labelX,labelY};
}

export function renderSpatialRelation({edge,source,target,selected=false,tabbable=false,markerId}){
  const {d,labelX,labelY}=spatialRelationGeometry(source,target);
  const isCanvasOnly=Boolean(edge.presentationOnly&&!edge.presentationOrder||edge.kind==='canvas-presentation'||edge.type==='canvas-only'||edge.type?.startsWith('canvas'));
  const styleClass=isCanvasOnly?'canvasOnly'
    :edge.styleClass&&['canonical','related','currentPath','canvasOnly'].includes(edge.styleClass)?edge.styleClass
    :/current.?path/i.test(String(edge.type||edge.kind||edge.label||''))?'currentPath'
    :/(optional|conditional|branch)/i.test(String(edge.type||''))?'related'
    :/(depend|linear|canonical|prereq|require|sequence|flow)/i.test(String(edge.type||''))?'canonical'
    :'related';
  const classToken=styleClass==='currentPath'?'current-path':styleClass==='canvasOnly'?'canvas-only':styleClass.toLowerCase();
  const edgeLabel=String(edge.label||edge.type||'');
  const strokeColor=selected?'var(--accent)':styleClass==='canvasOnly'?'color-mix(in srgb,var(--accent) 70%,#f59e0b)':styleClass==='canonical'?'color-mix(in srgb,var(--accent) 45%,#10b981)':styleClass==='currentPath'?'color-mix(in srgb,var(--accent) 55%,#a78bfa)':'color-mix(in srgb,var(--accent) 60%,#3b82f6)';
  const strokeDash=styleClass==='canvasOnly'?'stroke-dasharray="6 3"':styleClass==='canonical'?'':'stroke-dasharray="7 4"';
  const strokeWidth=selected?3:styleClass==='canvasOnly'?1.8:styleClass==='currentPath'?1.8:1.5;
  const aria=isCanvasOnly?`Canvas-only presentation link (non-canonical): ${source.label||source.id} to ${target.label||target.id}: ${edge.type}`:`${source.label||source.id} to ${target.label||target.id}: ${edge.type}${edge.direction==='bidirectional'?', bidirectional':''}`;
  const labelText=isCanvasOnly?`[Canvas] ${edgeLabel}`:edgeLabel;
  return `<g class="spatial-relation spatial-relation-${classToken}" data-edge="${esc(edge.id)}" data-edge-class="${styleClass}" data-presentation-only="${isCanvasOnly}" tabindex="${tabbable?'0':'-1'}" role="button" aria-pressed="${selected}" aria-label="${esc(aria)}" aria-keyshortcuts="F2 Shift+R"><path class="relation-hit-target" d="${d}" fill="none" stroke="transparent" stroke-width="18" vector-effect="non-scaling-stroke"/><path class="relation-line" d="${d}" fill="none" vector-effect="non-scaling-stroke" stroke="${strokeColor}" stroke-width="${strokeWidth}" ${strokeDash} marker-end="url(#${markerId})" ${edge.direction==='bidirectional'?`marker-start="url(#${markerId})"`:''}/><text class="relation-label relation-label-${classToken}" data-relation-label="${esc(edge.id)}" x="${labelX}" y="${labelY}" fill="${isCanvasOnly?'color-mix(in srgb,var(--accent) 85%,#f59e0b)':styleClass==='canonical'?'color-mix(in srgb,var(--accent) 55%,#10b981)':styleClass==='currentPath'?'color-mix(in srgb,var(--accent) 70%,#a78bfa)':'color-mix(in srgb,var(--accent) 70%,#3b82f6)'}" text-anchor="middle" font-size="11" font-weight="${isCanvasOnly||styleClass==='canonical'||styleClass==='currentPath'?'600':'500'}" direction="ltr">${esc(labelText)}</text></g>`;
}

export function spatialNodeGlyph(kind){return '<g transform="scale(.75)"><path d="'+spatialNodeIcon({type:kind}).path+'"/></g>';}

export function spatialTitleLines(value,limit=14){
  let remaining=Array.from(new Intl.Segmenter('und',{granularity:'grapheme'}).segment(String(value||'').replace(/\s+/gu,' ')),item=>item.segment);
  const lines=[];
  while(remaining.length&&lines.length<2){
    if(remaining.length<=limit){lines.push(remaining.join(''));break;}
    let cut=limit;for(let index=limit;index>=Math.floor(limit/2);index--)if(/\s/u.test(remaining[index])){cut=index;break;}
    const text=remaining.slice(0,cut).join('').trim();remaining=remaining.slice(cut);while(remaining.length&&/\s/u.test(remaining[0]))remaining.shift();
    lines.push(text+(lines.length===1&&remaining.length?'…':''));
  }
  return lines.length?lines:[''];
}

/** Exact broad-phase rectangle lookup; queries never drop intersecting obstacles. */
export function createSpatialRectIndex(cellSize=256){
 const cells=new Map                 (),wide=new Set     (),all=new Set     (),range=(b    )=>[Math.floor(b.x/cellSize),Math.floor((b.x+b.w)/cellSize),Math.floor(b.y/cellSize),Math.floor((b.y+b.h)/cellSize)];
 const visit=(b    ,fn    )=>{const [left,right,top,bottom]=range(b);if(![left,right,top,bottom].every(Number.isSafeInteger)||(right-left+1)*(bottom-top+1)>4096)return false;for(let x=left;x<=right;x++)for(let y=top;y<=bottom;y++)fn(x+':'+y);return true;};
 return {insert(box    ,value    =box){all.add(value);if(!visit(box,(key       )=>{let bucket=cells.get(key);if(!bucket){bucket=new Set();cells.set(key,bucket);}bucket.add(value);}))wide.add(value);},query(box    ){const found=new Set     (wide);if(!visit(box,(key       )=>{for(const value of cells.get(key)||[])found.add(value);}))return [...all];return [...found];}};
}
export function spatialCaptionPlacements(nodes,fontScale=1,edges=[],selectedIds=new Set(),geometryNodes=null){
 const placed=[],result=new Map();const selected=nodes.filter(n=>selectedIds.has(n.id));if(selected.length>1)placed.push({x:Math.min(...selected.map(n=>n.x))-6,y:Math.min(...selected.map(n=>n.y))-38,w:300*fontScale,h:22*fontScale});
 const nodeById=geometryNodes||new Map(nodes.map(n=>[n.id,n]));
 const segments=edges.map(edge=>{const a=nodeById.get(edge.source),b=nodeById.get(edge.target);if(!a||!b)return null;const geometry=spatialRelationGeometry(a,b),numbers=geometry.d.match(/-?[0-9.]+/g).map(Number),points=[];for(let i=0;i<=20;i++){const t=i/20,u=1-t;points.push({x:u*u*u*numbers[0]+3*u*u*t*numbers[2]+3*u*t*t*numbers[4]+t*t*t*numbers[6],y:u*u*u*numbers[1]+3*u*u*t*numbers[3]+3*u*t*t*numbers[5]+t*t*t*numbers[7]});}return {points,label:edge.label||edge.type,x:geometry.labelX,y:geometry.labelY};}).filter(Boolean);
 const crosses=(box,a,b)=>{let lo=0,hi=1;const dx=b.x-a.x,dy=b.y-a.y;for(const [p,q] of [[-dx,a.x-box.x],[dx,box.x+box.w-a.x],[-dy,a.y-box.y],[dy,box.y+box.h-a.y]]){if(p===0){if(q<0)return false;}else {const t=q/p;if(p<0)lo=Math.max(lo,t);else hi=Math.min(hi,t);if(lo>hi)return false;}}return true;};
 const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
 const nodeIndex=createSpatialRectIndex(),placedIndex=createSpatialRectIndex(),edgeIndex=createSpatialRectIndex(),labelIndex=createSpatialRectIndex();
 for(const n of nodes){const b={id:n.id,x:n.x+10,y:n.y,w:112,h:64};nodeIndex.insert(b);}
 for(const b of placed)placedIndex.insert(b);
 for(const edge of segments){for(let i=1;i<edge.points.length;i++){const a=edge.points[i-1],b=edge.points[i];edgeIndex.insert({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)},{edge,a,b});}if(edge.label){const b={x:edge.x-70*fontScale,y:edge.y-12*fontScale,w:140*fontScale,h:22*fontScale};labelIndex.insert(b);}}
 for(const node of nodes){
  const candidates=[{x:66,y:-20*fontScale,anchor:'middle'},...[36,68,100,132,164].flatMap(distance=>[{x:66,y:-(20+distance)*fontScale,anchor:'middle'},{x:132+distance,y:14,anchor:'start'},{x:-distance,y:14,anchor:'end'},{x:66,y:62+(22+distance)*fontScale,anchor:'middle'}])];
  let best=null;
  for(const [index,candidate] of candidates.entries()){
   const box={x:node.x+candidate.x-(candidate.anchor==='middle'?82*fontScale:candidate.anchor==='end'?164*fontScale:0),y:node.y+candidate.y-11*fontScale,w:164*fontScale,h:28*fontScale};
   const crossed=new Set();for(const segment of edgeIndex.query(box))if(!crossed.has(segment.edge)&&crosses(box,segment.a,segment.b))crossed.add(segment.edge);
   const score=nodeIndex.query(box).reduce((sum,n)=>sum+(n.id===node.id?0:overlap(box,n)*20),0)+placedIndex.query(box).reduce((sum,b)=>sum+overlap(box,b)*50,0)+crossed.size*1500+labelIndex.query(box).reduce((sum,b)=>sum+overlap(box,b)*5,0)+index;
   if(!best||score<best.score)best={...candidate,box,score,leader:index!==0};
   if(score===0)break;
  }
  placedIndex.insert(best.box);result.set(node.id,best);
 }
 return result;
}
export function renderSpatialNode({node,selected=false,tabbable=false,caption={x:66,y:-20,anchor:'middle',leader:false},fontScale=1}){
  const icon=spatialNodeIcon(node),label=String(node.label||node.id||''),kind=String(node.deviceType||node.type||node.kind||'Object');
  const lines=spatialTitleLines(label,24),id=String(node.canonicalRef?.objectId||node.id||''),status=String(node.status||'');
  const colors={network:'#72cbe5',security:'#e8ad72',compute:'#87b5f5',data:'#a69be8',identity:'#85d6b4',service:'#83c9c8',knowledge:'#9ebfe5',workflow:'#c8a6ec',custom:'#a3bac9'},color=colors[icon.category]||'var(--accent)';
  const statusColor=/down|error|fail/i.test(status)?'var(--bad)':/up|running|ready/i.test(status)?'var(--good)':'var(--text3)';
  const title=(caption.leader?`<path data-caption-leader d="M66 0L${caption.x} ${caption.y+16}" stroke="var(--text3)" opacity=".45" fill="none" pointer-events="none"/>`:'')+lines.slice(0,2).map((line,i)=>`<text class="node-title" x="${caption.x}" y="${caption.y+i*13*fontScale}" text-anchor="${firstStrongTextDirection(line)==='rtl'?(caption.anchor==='start'?'end':caption.anchor==='end'?'start':'middle'):caption.anchor}" font-size="${11*fontScale}" font-weight="500" fill="var(--text)" direction="${firstStrongTextDirection(line)||'ltr'}" unicode-bidi="plaintext">${esc(line)}</text>`).join('');
  const duplicate=node.presentationState?.duplicateOf||node.duplicateOf;
  return `<g class="spatial-node-card" data-node-presentation="glyph-first" data-node="${esc(node.id)}" data-node-kind="${esc(kind)}" data-icon-key="${icon.id}" data-category="${icon.category}" data-position-locked="${node.locked===true}" data-duplicate="${!!duplicate}" transform="translate(${node.x},${node.y})" tabindex="${tabbable?'0':'-1'}" role="button" aria-pressed="${selected}" aria-label="${esc(label+' · '+kind+' · '+id+(status?' · '+status:''))}"><title>${esc(label+'\n'+kind+'\n'+id+(status?'\n'+status:''))}</title><rect class="node-surface" width="132" height="62" rx="10" fill="transparent" stroke="${selected?'var(--accent)':'transparent'}" stroke-width="${selected?2:0}"/>${renderSpatialGlyph(icon,color)}${title}${status?`<circle cx="123" cy="9" r="3" fill="${statusColor}"/>`:''}${node.locked?'<path data-position-lock-mark d="M114 8v-3a3 3 0 0 1 6 0v3m-7 0h8v7h-8z" fill="none" stroke="var(--text3)" stroke-width="1.2"/>':''}</g>`;
}

export function renderMultiSelectionGroupBoundary({nodes,selectedIds}){
  if(!selectedIds||selectedIds.size<=1)return '';
  const selectedNodes=nodes.filter(n=>selectedIds.has(n.id)&&Number.isFinite(n.x)&&Number.isFinite(n.y));
  if(selectedNodes.length<=1)return '';
  const pad=16,nodeW=132,nodeH=62;
  const minX=Math.min(...selectedNodes.map(n=>n.x))-pad;
  const minY=Math.min(...selectedNodes.map(n=>n.y))-pad;
  const maxX=Math.max(...selectedNodes.map(n=>n.x+nodeW))+pad;
  const maxY=Math.max(...selectedNodes.map(n=>n.y+nodeH))+pad;
  const width=maxX-minX,height=maxY-minY;
  return `<g class="spatial-multi-selection-group" data-selection-count="${selectedNodes.length}"><rect class="group-boundary" x="${minX}" y="${minY}" width="${width}" height="${height}" fill="color-mix(in srgb,var(--accent) 6%,transparent)" stroke="var(--accent)" stroke-width="1.5" stroke-dasharray="6 4" rx="10"/><text class="group-label" x="${minX+10}" y="${minY-6}" font-size="11" font-weight="700" font-family="var(--mono)" fill="var(--accent)">GROUP BOUNDARY (${selectedNodes.length} selected)</text></g>`;
}

export function spatialReadout({zoom,selectionCount,nodeCount,relationSelected=false}){
  return `${Math.round(zoom*100)}% · ${selectionCount} selected · ${nodeCount} objects${relationSelected?' · relation selected':''}`;
}
