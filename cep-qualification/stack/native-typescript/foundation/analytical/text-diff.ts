/** Derived exact-text projection. No normalization, source writes or domain authority. */
const tokenize=(text,granularity:string='word')=>Array.from(new Intl.Segmenter('und',{granularity:granularity as 'word'|'grapheme'}).segment(text),part=>part.segment);
const MAX_CELLS=8000000;
function lengths(a,b){
  let previous=new Uint32Array(b.length+1);
  for(const x of a){const next=new Uint32Array(b.length+1);for(let j=0;j<b.length;j++)next[j+1]=x===b[j]?previous[j]+1:Math.max(previous[j+1],next[j]);previous=next;}
  return previous;
}
export function smartDynamicTextDiff(leftText,rightText,{granularity='word',refine=true}={}){
  if(typeof leftText!=='string'||typeof rightText!=='string')throw Error('TEXT_DIFF_STRINGS_REQUIRED');
  const left=tokenize(leftText,granularity),right=tokenize(rightText,granularity),operations=[];let cells=0,boundedFallback=false;
  const push=(kind,l='',r='')=>{const last=operations.at(-1);if(last?.kind===kind){last.left+=l;last.right+=r;}else operations.push({kind,left:l,right:r});};
  const visit=(a,b)=>{
    let start=0;while(start<a.length&&start<b.length&&a[start]===b[start]){push('UNCHANGED',a[start],b[start]);start++;}
    a=a.slice(start);b=b.slice(start);let end=0;
    while(end<a.length&&end<b.length&&a[a.length-1-end]===b[b.length-1-end])end++;
    const suffix=end?a.slice(a.length-end):[];if(end){a=a.slice(0,-end);b=b.slice(0,-end);}
    if(!a.length){if(b.length)push('INSERTED','',b.join(''));}
    else if(!b.length)push('DELETED',a.join(''),'');
    else if(a.length===1){const match=b.indexOf(a[0]);if(match<0){push('DELETED',a[0],'');push('INSERTED','',b.join(''));}else{if(match)push('INSERTED','',b.slice(0,match).join(''));push('UNCHANGED',a[0],b[match]);if(match+1<b.length)push('INSERTED','',b.slice(match+1).join(''));}}
    else{
      cells+=a.length*b.length;if(cells>MAX_CELLS){boundedFallback=true;push('DELETED',a.join(''),'');push('INSERTED','',b.join(''));for(const token of suffix)push('UNCHANGED',token,token);return;}
      const mid=Math.floor(a.length/2),before=lengths(a.slice(0,mid),b),after=lengths(a.slice(mid).reverse(),[...b].reverse());
      let split=0,best=-1;for(let j=0;j<=b.length;j++){const score=before[j]+after[b.length-j];if(score>best){best=score;split=j;}}
      visit(a.slice(0,mid),b.slice(0,split));visit(a.slice(mid),b.slice(split));
    }
    for(const token of suffix)push('UNCHANGED',token,token);
  };
  visit(left,right);
  const spans=[];
  for(let i=0;i<operations.length;i++){
    const op=operations[i];
    if(op.kind!=='UNCHANGED'){
      let l=op.left,r=op.right;
      while(i+1<operations.length&&operations[i+1].kind!=='UNCHANGED'){const next=operations[++i];l+=next.left;r+=next.right;}
      // A short unchanged gap between two changes is part of one readable phrase.
      while(i+2<operations.length&&operations[i+1].kind==='UNCHANGED'&&/^\s{1,2}$/u.test(operations[i+1].left)&&operations[i+2].kind!=='UNCHANGED'){
        const gap=operations[++i],next=operations[++i];l+=gap.left+next.left;r+=gap.right+next.right;
        while(i+1<operations.length&&operations[i+1].kind!=='UNCHANGED'){const more=operations[++i];l+=more.left;r+=more.right;}
      }
      spans.push({kind:l&&r?'REPLACED':l?'DELETED':'INSERTED',left:l,right:r});
    }else spans.push({...op});
  }
  const precise=[];
  for(const span of spans){
    if(refine&&span.kind==='REPLACED'&&span.left.length+span.right.length<=4096){
      const detail=smartDynamicTextDiff(span.left,span.right,{granularity:'grapheme',refine:false});
      boundedFallback ||= detail.boundedFallback;precise.push(...detail.spans.map(value=>({...value})));
    }else {
      // A long changed phrase skips grapheme refinement; it is a coarse
      // presentation even when the word-level LCS stayed within its budget.
      if(refine&&span.kind==='REPLACED')boundedFallback=true;
      precise.push(span);
    }
  }
  let leftOffset=0,rightOffset=0;
  for(const span of precise){Object.assign(span,{leftStart:leftOffset,rightStart:rightOffset});leftOffset+=span.left.length;rightOffset+=span.right.length;Object.freeze(span);}
  if(precise.map(s=>s.left).join('')!==leftText||precise.map(s=>s.right).join('')!==rightText)throw Error('TEXT_DIFF_SOURCE_RECONSTRUCTION_FAILED');
  return Object.freeze({version:'cep.smart-text-diff.v2',precision:boundedFallback?'bounded':granularity==='word'?(refine?'word+grapheme':'word'):'grapheme',boundedFallback,identical:leftText===rightText,spans:Object.freeze(precise),sourceBytesUnchanged:true});
}

export function renderTextDiffSide(doc,projection,side){
  if(side!=='left'&&side!=='right')throw Error('TEXT_DIFF_SIDE_REQUIRED');
  const fragment=doc.createDocumentFragment();
  for(const span of projection.spans){const text=span[side];if(!text)continue;
    if(span.kind==='UNCHANGED')fragment.append(doc.createTextNode(text));
    else{const mark=doc.createElement('mark');mark.className=`ac-text-change ac-text-${side}`;mark.dataset.textDiffKind=span.kind;
      mark.setAttribute('dir',/^[A-Za-z0-9_.:\/-]+$/.test(text.trim())?'ltr':'auto');mark.style.unicodeBidi='isolate';mark.textContent=text;fragment.append(mark);}
  }
  return fragment;
}

/** One reading flow, with semantic deletions/insertions and exact source text. */
export function renderTextDiffInline(doc,projection){
  const fragment=doc.createDocumentFragment();
  for(const span of projection.spans){
    if(span.kind==='UNCHANGED'){fragment.append(doc.createTextNode(span.right));continue;}
    for(const [side,tag,label] of [['left','del','Removed / محذوف'],['right','ins','Added / مضاف']]){
      if(!span[side])continue;
      const mark=doc.createElement(tag);mark.className=`ac-text-change ac-text-${side}`;
      mark.dataset.textDiffKind=span.kind;mark.dataset.diffSide=side;
      mark.setAttribute('aria-label',label);mark.setAttribute('dir','auto');
      mark.style.unicodeBidi='isolate';mark.textContent=span[side];fragment.append(mark);
    }
  }
  return fragment;
}
