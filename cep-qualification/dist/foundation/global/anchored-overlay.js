/** Shared viewport geometry for an already owned fixed-position action surface. */
export function placeAnchoredOverlay(element    ,rect    ,{gap=6,padding=8,center=false,adjacent=false,window:win=element?.ownerDocument?.defaultView}    ={}){
 if(!element||!rect)return false;const vv=win?.visualViewport,vp={left:vv?.offsetLeft||0,top:vv?.offsetTop||0,width:vv?.width||win?.innerWidth||1440,height:vv?.height||win?.innerHeight||900},clamp=(n       ,a       ,b       )=>Math.max(a,Math.min(b,n));
 // Fixed descendants can still have a transformed containing block. Measure
 // its actual viewport origin and scale rather than mixing CSS/local pixels.
 element.style.left='0px';element.style.top='0px';const origin=element.getBoundingClientRect(),sx=origin.width/(element.offsetWidth||origin.width)||1,sy=origin.height/(element.offsetHeight||origin.height)||1;
 const width=Math.min(origin.width||300,Math.max(1,vp.width-padding*2)),height=Math.min(origin.height||260,Math.max(1,vp.height-padding*2));let left=center?rect.left+((rect.width??rect.right-rect.left)-width)/2:rect.left;
 let y=rect.bottom+gap;if(y+height>vp.top+vp.height-padding)y=Math.max(vp.top+padding,rect.top-height-gap);
 if(adjacent&&y<rect.bottom&&y+height>rect.top){
   const end=rect.right+gap,start=rect.left-width-gap,canEnd=end+width<=vp.left+vp.width-padding,canStart=start>=vp.left+padding;
   if(canEnd||canStart){left=canStart&&(element.dir==='rtl'||!canEnd)?start:end;y=rect.top;}
 }
 element.style.left=((clamp(left,vp.left+padding,Math.max(vp.left+padding,vp.left+vp.width-width-padding))-origin.left)/sx)+'px';element.style.top=((clamp(y,vp.top+padding,Math.max(vp.top+padding,vp.top+vp.height-height-padding))-origin.top)/sy)+'px';return true;
}
