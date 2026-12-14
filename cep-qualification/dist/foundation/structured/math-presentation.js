



let loaded                           =null;
const vendorPath='../../vendor/katex/katex.min.mjs';

function localRenderer(){
  loaded??=import(vendorPath).then(()=>{
    const renderer=(globalThis                                           ).katex;
    if(!renderer)throw Error('STRUCTURED_MATH_RENDERER_UNAVAILABLE');
    return renderer;
  }).catch(error=>{loaded=null;throw error;});
  return loaded;
}

/** Project math only in read views, leaving the editable markup and source intact. */
export async function renderStructuredMath(root            ){
  if(root.dataset.structuredMode==='edit'||!root.querySelector('span[data-cep-math]'))return;
  try{
    const renderer=await localRenderer();
    if(!root.isConnected||root.getAttribute('data-structured-mode')==='edit')return;
    for(const node of root.querySelectorAll             ('span[data-cep-math]')){
      if(node.dataset.cepMathRendered||node.closest('[contenteditable="true"]'))continue;
      try{
        node.innerHTML=renderer.renderToString(node.textContent||'',{
          displayMode:node.dataset.cepMath==='display',output:'mathml',throwOnError:true,trust:false
        });
        node.dataset.cepMathRendered='true';
      }catch{
        node.dataset.cepMathRendered='unsupported';
      }
    }
  }catch{
    // The content stays readable as the exact editable math source.
  }
}
