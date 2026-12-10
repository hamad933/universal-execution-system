/** Geometry chooses a canonical slot, independently of filtered DOM sibling order. */
export function resolveOrganizationDrop({rows,nodes,x,y,rtl=false,step=18,canContain,rootParent=null,siblingEligible=()=>true}    ){
 if(!rows.length)return {parentId:rootParent,siblingIndex:0,slot:'gap',targetId:null,element:null};
 const byId=new Map(nodes.map(n=>[n.id,n])),visible=rows.filter(r=>r.box.height>0);
 const descendant=(id       ,ancestor       )=>{const seen=new Set();while(id&&!seen.has(id)){if(id===ancestor)return true;seen.add(id);id=(byId.get(id)       )?.parentId;}return false;};
 let hit=visible.find(r=>y>=r.box.top&&y<=r.box.bottom);
 if(!hit)hit=visible.reduce((best,row)=>Math.abs(y-(row.box.top+row.box.bottom)/2)<Math.abs(y-(best.box.top+best.box.bottom)/2)?row:best,visible[0]);
 let node    =byId.get(hit.id);if(!node)return null;
 const above=y<visible[0].box.top,below=y>visible.at(-1).box.bottom;
 if(above||below){
  const roots=nodes.filter(n=>!n.archived&&!n.virtual&&siblingEligible(n)&&(n.parentId||null)===rootParent).sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));
  const anchor=above?roots[0]:roots.at(-1),row=anchor&&visible.find(r=>r.id===anchor.id);
  const marker=above?(row||hit):(anchor?visible.filter(r=>descendant(r.id,anchor.id)).at(-1):null)||hit;
  return {parentId:rootParent,siblingIndex:above?0:roots.length,slot:above?'before':'after',targetId:anchor?.id||null,element:marker.element,indicatorElement:(row||marker).element};
 }
 const level=Number(hit.level)||1,rowById=new Map(visible.map(row=>[row.id,row])),chain=[{node,row:hit}],seen=new Set([node.id]);
 while(byId.has(node.parentId)&&rowById.has(node.parentId)&&!seen.has(node.parentId)){node=byId.get(node.parentId);seen.add(node.id);chain.unshift({node,row:rowById.get(node.id)});}
 // Match real expander positions. The donor may use 24px indentation, scaled
 // spacing, RTL or a different theme; a fixed 18px estimate shifts ancestors.
 const leading=row=>rtl?-row.expander.right:row.expander.left,point=rtl?-x:x;
 let chosen=chain[0];
 for(let index=1;index<chain.length;index++){const candidate=chain[index],unit=Math.abs(leading(candidate.row)-leading(chain[index-1].row))||step;if(point>=leading(candidate.row)-unit*.35)chosen=candidate;else break;}
 node=chosen.node;const depth=Number(chosen.row.level)||1;
 const fraction=(y-hit.box.top)/hit.box.height;
 let slot=depth<level?(fraction<.5?'before':'after'):canContain(node)&&fraction>=.3&&fraction<=.7?'into':fraction<.5?'before':'after';
 if(node.virtual&&canContain(node))slot='into';
 const parentId=slot==='into'?node.id:node.parentId||null;
 const siblings=nodes.filter(n=>!n.archived&&!n.virtual&&siblingEligible(n)&&(n.parentId||null)===parentId).sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));
 const siblingIndex=slot==='into'?siblings.length:Math.max(0,siblings.findIndex(n=>n.id===node.id))+(slot==='after'?1:0);
 let marker=visible.find(r=>r.id===node.id)||hit;
 if(slot==='after'){
  const branch=visible.filter(r=>descendant(r.id,node.id));if(branch.length)marker=branch.at(-1);
 }
 const anchor=rowById.get(node.id)||hit;
 return {parentId,siblingIndex,slot,targetId:node.id,element:marker.element,indicatorElement:anchor.element,depth};
}
