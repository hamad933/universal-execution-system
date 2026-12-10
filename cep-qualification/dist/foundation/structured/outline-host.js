import {STRUCTURED_OUTLINE_PRESENTATION_DESCRIPTOR_CONTRACT} from './outline-descriptor.js';

export const STRUCTURED_OUTLINE_HOST_CONTRACT=Object.freeze({
  id:'StructuredOutlineHost',
  version:'1.0.0',
  compatibility:'SEMVER',
  owner:'Structured Family',
  descriptorContract:STRUCTURED_OUTLINE_PRESENTATION_DESCRIPTOR_CONTRACT.id,
  presentationClasses:Object.freeze(['treebranch','treeitem','treechildren','treeexp','treeico','treelabel','tree-secondary','treeid','treecount','treematch']),
  domainNeutral:true,
  ownsQuickJump:false,
  ownsDomainSearchRanking:false,
  ownsDomainRouting:false,
  ownsCanonicalStructureMutation:false
});

const lower=value=>String(value??'').toLocaleLowerCase();
const ancestryDocuments=new WeakSet          ();
export function mountOutlineAncestry(document         ){
  if(!document.head?.append||ancestryDocuments.has(document))return;ancestryDocuments.add(document);
  const style=document.createElement('style');style.dataset.outlineAncestryStyle='true';style.textContent=`
  .treebranch[data-outline-ancestry]{position:relative;min-inline-size:0;--outline-step:calc(24px * var(--cep-ui-scale,1));--outline-anchor:calc(14px * var(--cep-ui-scale,1));--outline-guide:color-mix(in srgb,var(--text3,#8295a7) 48%,transparent)}
  .organization-pane .treebranch[data-outline-ancestry]{--outline-step:calc(12px * var(--cep-ui-scale,1));--outline-anchor:calc(8px * var(--cep-ui-scale,1))}
  .organization-pane .treebranch[data-outline-ancestry][data-compact-depth]{--outline-step:calc(4px * var(--cep-ui-scale,1));--outline-anchor:calc(3px * var(--cep-ui-scale,1))}
  .organization-pane .treebranch[data-outline-ancestry][data-flat-depth]{--outline-step:0px}
  .organization-pane [data-flat-depth]>.tree-row-frame>[data-tree-guide],.organization-pane [data-flat-depth]>[data-tree-guide]{display:none}
  .treebranch[data-outline-ancestry]>.tree-row-frame{position:relative;min-inline-size:0}
  :is(#leftPane,body) .treebranch[data-outline-ancestry]>.treechildren{position:relative;display:block;margin:0!important;margin-inline-start:var(--outline-step)!important;padding:0!important;border:0!important}
  :is(#leftPane,body) .treebranch[data-outline-ancestry]>.treechildren:before{display:none!important;content:none!important}
  .treebranch[data-outline-ancestry]>.treechildren[hidden]{display:none!important}
  :is(#leftPane,body) .treebranch[data-outline-ancestry]>.tree-row-frame>.treeitem{inline-size:100%;box-sizing:border-box;padding-inline-start:calc(6px * var(--cep-ui-scale,1))!important;gap:calc(5px * var(--cep-ui-scale,1))}
  :is(#leftPane,body) .treebranch[data-outline-ancestry] .tree-row-frame>.treeitem>.treeexp{inline-size:calc(16px * var(--cep-ui-scale,1))!important;min-inline-size:calc(16px * var(--cep-ui-scale,1))!important;max-inline-size:calc(16px * var(--cep-ui-scale,1))!important;flex-shrink:0}
  [data-tree-guide]{position:absolute;pointer-events:none;user-select:none;border-color:var(--outline-guide);z-index:0}
  .tree-branch-rail{inset-inline-start:calc(var(--outline-anchor) - var(--outline-step));inset-block:0;border-inline-start:1px solid var(--outline-guide)}
  .tree-branch-elbow{inset-inline-start:calc(var(--outline-anchor) - var(--outline-step));inset-block-start:0;block-size:50%;inline-size:calc(var(--outline-step) - var(--outline-anchor) + 4px * var(--cep-ui-scale,1));box-sizing:border-box;border-inline-start:1px solid var(--outline-guide);border-block-end:1px solid var(--outline-guide)}
  .tree-child-stem{inset-inline-start:var(--outline-anchor);inset-block-start:50%;inset-block-end:0;border-inline-start:1px solid var(--outline-guide)}
  .treebranch[data-outline-flat]>.tree-row-frame{padding-inline-start:calc(var(--outline-flat-depth)*8px * var(--cep-ui-scale,1))}
  .treebranch[data-outline-flat] [data-tree-guide]{display:none}
  @media(forced-colors:active){.treebranch[data-outline-ancestry]{--outline-guide:CanvasText}}
  `;document.head.append(style);
}
/** HTML consumers share the same depth/sibling geometry without losing their own row contents. */
export function outlineHierarchyMarkup(row       ,children       ,{level=1,pos=1,setSize=1,expanded=false}={}){
 const elbow=level>1?'<span class="tree-branch-elbow" data-tree-guide="elbow" aria-hidden="true"></span>':'',rail=level>1&&pos<setSize?'<span class="tree-branch-rail" data-tree-guide="ancestor" aria-hidden="true"></span>':'',stem=expanded&&children?'<span class="tree-child-stem" data-tree-guide="child" aria-hidden="true"></span>':'';
 return `<div class="treebranch" data-outline-ancestry="true" data-tree-depth="${level}" ${level>=13?'data-flat-depth':level>=7?'data-compact-depth':''} data-last-sibling="${pos===setSize}">${rail}<div class="tree-row-frame">${elbow}${row}${stem}</div>${children?`<div class="treechildren" role="group" ${expanded?'':'hidden'}>${children}</div>`:''}</div>`;
}
const appendHighlighted=(document,parent,value,query)=>{
  const text=String(value??''),needle=lower(query);
  if(!needle){parent.append(document.createTextNode(text));return;}
  const index=lower(text).indexOf(needle);
  if(index<0){parent.append(document.createTextNode(text));return;}
  if(index)parent.append(document.createTextNode(text.slice(0,index)));
  const mark=document.createElement('span');mark.className='treematch';mark.textContent=text.slice(index,index+String(query).length);parent.append(mark);
  if(index+String(query).length<text.length)parent.append(document.createTextNode(text.slice(index+String(query).length)));
};
const trustedIcon=(element,iconRenderer,key)=>{if(!key||typeof iconRenderer!=='function')return;element.innerHTML=String(iconRenderer(key)||'');};

export function renderStructuredOutlineNode(document,node,{query='',iconRenderer=null,level=1,pos=1,setSize=1}={}){
  mountOutlineAncestry(document);
  const root=renderOutlineBranch(document,node,query,iconRenderer,level,pos,setSize);
  const pending=root.children?[{node,host:root.children,level:level+1}]:[];
  while(pending.length){
    const {node,host,level}=pending.pop() ;
    for(const [index,child] of node.children.entries()){
      const rendered=renderOutlineBranch(document,child,query,iconRenderer,level,index+1,node.children.length);
      host.append(rendered.branch);
      if(rendered.children)pending.push({node:child,host:rendered.children,level:level+1});
    }
  }
  return root.branch;
}

function renderOutlineBranch(document,node,query,iconRenderer,level,pos,setSize,flat=false){
  const branch=document.createElement('div');branch.className='treebranch';branch.dataset.outlineAncestry='true';branch.dataset.treeDepth=String(level);if(level>=13)branch.dataset.flatDepth='';else if(level>=7)branch.dataset.compactDepth='';branch.dataset.lastSibling=String(pos===setSize);
  const rowFrame=document.createElement('div');rowFrame.className='tree-row-frame';branch.append(rowFrame);
  if(level>1&&!flat){const elbow=document.createElement('span');elbow.className='tree-branch-elbow';elbow.dataset.treeGuide='elbow';elbow.setAttribute('aria-hidden','true');rowFrame.append(elbow);if(pos<setSize){const rail=document.createElement('span');rail.className='tree-branch-rail';rail.dataset.treeGuide='ancestor';rail.setAttribute('aria-hidden','true');branch.prepend(rail);}}
  const isLeaf=!node.children?.length,expanded=!isLeaf&&(node.forceExpanded||node.expanded);
  const button=document.createElement('button');button.type='button';button.className=`treeitem${node.variantClass?` ${node.variantClass}`:''}`;
  button.dataset.treeId=node.id;button.dataset.kind=node.kind;button.dataset.leaf=String(isLeaf);button.dataset.path=String(!!node.onActivePath);
  button.dataset.hasChildren=String(!isLeaf);
  for(const [key,value] of Object.entries(node.activationDataset||{}))button.dataset[key]=value;
  button.setAttribute('role','treeitem');button.setAttribute('aria-level',String(level));button.setAttribute('aria-posinset',String(pos));button.setAttribute('aria-setsize',String(setSize));button.setAttribute('aria-selected',String(!!node.selected));
  if(node.current)button.setAttribute('aria-current','page');if(!isLeaf)button.setAttribute('aria-expanded',String(expanded));button.tabIndex=node.focused?0:-1;
  const expander=document.createElement('span');expander.className='treeexp';if(!isLeaf)trustedIcon(expander,iconRenderer,'i-chev');button.append(expander);
  const icon=document.createElement('span');icon.className='treeico';trustedIcon(icon,iconRenderer,node.iconKey);button.append(icon);
  const label=document.createElement('span');label.className='treelabel';const strong=document.createElement('strong');strong.setAttribute('dir','auto');strong.title=String(node.label??'');appendHighlighted(document,strong,node.label,query);label.append(strong);
  if(node.secondary?.length){const secondary=document.createElement('span');secondary.className='tree-secondary';for(const part of node.secondary){const partEl=document.createElement(part.element==='bdi'?'bdi':'small');if(part.element==='bdi')partEl.className='treeid';partEl.setAttribute('dir',part.direction||'auto');appendHighlighted(document,partEl,part.text,query);secondary.append(partEl)}label.append(secondary)}
  button.append(label);
  if(node.countText!==null){const count=document.createElement('span');count.className='treecount';count.textContent=node.countText||'';button.append(count)}
  if(node.statusText){const status=document.createElement('span');status.className=node.statusClass||'outline-result-state';status.textContent=node.statusText;button.append(status)}
  rowFrame.append(button);
  if(expanded&&!flat){const stem=document.createElement('span');stem.className='tree-child-stem';stem.dataset.treeGuide='child';stem.setAttribute('aria-hidden','true');rowFrame.append(stem);}
  const children=expanded&&!flat?document.createElement('div'):null;
  if(children){children.className='treechildren';children.setAttribute('role','group');branch.append(children);}
  return {branch,children,button,expanded};
}

const renderSummary=(document,element,summary)=>{
  if(!element)return;
  element.replaceChildren();
  if(!summary){element.append(document.createElement('span')).textContent='—';element.removeAttribute('title');return;}
  if(summary.kind==='path'){
    if(!summary.labels.length){element.append(document.createElement('span')).textContent='—';element.removeAttribute('title');return;}
    summary.labels.forEach((label,index)=>{const part=document.createElement('span');part.setAttribute('dir','auto');part.textContent=label;element.append(part);if(index<summary.labels.length-1){const separator=document.createElement('b');separator.setAttribute('aria-hidden','true');separator.textContent='›';element.append(separator)}});
    if(summary.title)element.title=summary.title;else element.removeAttribute('title');return;
  }
  const part=document.createElement('span');part.textContent=summary.text;element.append(part);if(summary.title)element.title=summary.title;else element.removeAttribute('title');
};

function outlineExceedsDepth(nodes,maximumDepth){
  const pending=[{nodes,depth:1}];
  while(pending.length){
    const frame=pending.pop() ;
    if(frame.depth>maximumDepth)return true;
    for(const node of frame.nodes)if(node.children?.length&&(node.expanded||node.forceExpanded))pending.push({nodes:node.children,depth:frame.depth+1});
  }
  return false;
}

function appendFlatOutline(fragment,descriptor,iconRenderer){
  const document=fragment.ownerDocument;
  mountOutlineAncestry(document);
  const pending=[{nodes:descriptor.nodes,parentId:null,depth:1,index:0}];
  while(pending.length){
    const frame=pending.at(-1) ;
    if(frame.index>=frame.nodes.length){pending.pop();continue;}
    const node=frame.nodes[frame.index++],{branch,button,expanded}=renderOutlineBranch(document,node,descriptor.query,iconRenderer,frame.depth,frame.index,frame.nodes.length,true);
    branch.dataset.outlineFlat='true';
    branch.style.setProperty('--outline-flat-depth',String(Math.min(frame.depth-1,12)));
    if(frame.parentId)button.dataset.treeParentId=frame.parentId;
    fragment.append(branch);
    if(expanded)pending.push({nodes:node.children,parentId:node.id,depth:frame.depth+1,index:0});
  }
}

export function renderStructuredOutline(host,descriptor,{document=host?.ownerDocument,iconRenderer=null,countElement=null,emptyElement=null,summaryElement=null,flatAfterDepth=null}={}){
  if(!host||!document)throw Error('STRUCTURED_OUTLINE_HOST_REQUIRED');
  if(descriptor?.contract?.id!==STRUCTURED_OUTLINE_PRESENTATION_DESCRIPTOR_CONTRACT.id)throw Error('STRUCTURED_OUTLINE_DESCRIPTOR_CONTRACT_REQUIRED');
  const priorFocus=host.contains(document.activeElement)?document.activeElement?.closest?.('.treeitem')?.getAttribute('data-tree-id'):null;
  host.replaceChildren();host.setAttribute('role','tree');host.setAttribute('aria-label',descriptor.ariaLabel);host.dataset.outlineOwner=STRUCTURED_OUTLINE_HOST_CONTRACT.id;host.dataset.outlineMode=descriptor.mode;
  const fragment=document.createDocumentFragment();
  if(flatAfterDepth!=null&&outlineExceedsDepth(descriptor.nodes,flatAfterDepth))appendFlatOutline(fragment,descriptor,iconRenderer);
  else descriptor.nodes.forEach((node,index)=>fragment.append(renderStructuredOutlineNode(document,node,{query:descriptor.query,iconRenderer,level:1,pos:index+1,setSize:descriptor.nodes.length})));
  host.append(fragment);
  const visible=[...host.querySelectorAll('.treeitem')];let focused=visible.find(item=>item.tabIndex===0)||null;if(!focused&&visible.length){focused=visible[0];focused.tabIndex=0}
  if(countElement)countElement.textContent=String(visible.length);if(emptyElement)emptyElement.hidden=!!visible.length;host.hidden=!visible.length;renderSummary(document,summaryElement,descriptor.summary);
  if(priorFocus){const retained=visible.find(item=>item.dataset.treeId===priorFocus);if(retained){visible.forEach(item=>item.tabIndex=item===retained?0:-1);focused=retained;retained.focus({preventScroll:true});}}
  return Object.freeze({owner:STRUCTURED_OUTLINE_HOST_CONTRACT.id,mode:descriptor.mode,visibleCount:visible.length,focusedId:focused?.dataset.treeId||null,selectedId:host.querySelector('.treeitem[aria-selected="true"]')?.dataset.treeId||null,empty:visible.length===0});
}

export function resolveStructuredOutlineKeyboardIntent({key,item,items,hasChildren=false,expanded=false,parentId=null}                                                                                                                  ={}){
  const list=Array.isArray(items)?items:[],index=list.indexOf(item);
  if(!item||index<0)return Object.freeze({handled:false});
  if(key==='ArrowDown')return Object.freeze({handled:true,action:'focus',target:list[Math.min(list.length-1,index+1)]||item});
  if(key==='ArrowUp')return Object.freeze({handled:true,action:'focus',target:list[Math.max(0,index-1)]||item});
  if(key==='Home')return Object.freeze({handled:true,action:'focus',target:list[0]||item});
  if(key==='End')return Object.freeze({handled:true,action:'focus',target:list.at(-1)||item});
  if(key==='ArrowRight'&&hasChildren&&!expanded)return Object.freeze({handled:true,action:'expand',targetId:item.dataset.treeId});
  if(key==='ArrowRight'&&hasChildren&&expanded)return Object.freeze({handled:true,action:'focus',target:list[index+1]||item});
  if(key==='ArrowLeft'&&hasChildren&&expanded)return Object.freeze({handled:true,action:'collapse',targetId:item.dataset.treeId});
  if(key==='ArrowLeft'&&parentId)return Object.freeze({handled:true,action:'focus-id',targetId:parentId});
  if(key==='Enter'||key===' ')return Object.freeze({handled:true,action:'activate',targetId:item.dataset.treeId});
  return Object.freeze({handled:false});
}
