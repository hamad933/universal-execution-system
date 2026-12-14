import {imageValidationIssue} from './image-schema.js';
import {tableValidationIssue} from './table.js';

/** Shared structural admission for editors, clipboard, and the official provider. */
                                                                                                                                                         // Type contract.
export const STRUCTURED_BLOCK_TYPES                                                        = Object.freeze([
  Object.freeze({type:'paragraph',label:'فقرة',icon:'i-text',container:true,splittable:true}),
  Object.freeze({type:'h2',label:'عنوان رئيسي',icon:'i-type',container:true,splittable:true}),
  Object.freeze({type:'h3',label:'عنوان فرعي',icon:'i-type',container:true,splittable:true}),
  Object.freeze({type:'bullet',label:'عنصر قائمة نقطية',icon:'i-list',container:true,list:true,splittable:true}),
  Object.freeze({type:'number',label:'عنصر قائمة مرقمة',icon:'i-list',container:true,list:true,splittable:true}),
  Object.freeze({type:'toggle',label:'قسم قابل للطي',icon:'i-chev',container:true,toggle:true,splittable:false}),
  Object.freeze({type:'callout',label:'تنبيه',icon:'i-info',container:true,splittable:true}),
  Object.freeze({type:'quote',label:'اقتباس',icon:'i-quote',container:true,splittable:true}),
  Object.freeze({type:'code',label:'كتلة كود',icon:'i-code',container:true,splittable:false}),
  Object.freeze({type:'reference',label:'مرجع',icon:'i-ref',container:true,splittable:false}),
  Object.freeze({type:'table',label:'جدول',icon:'i-grid',container:true,splittable:false}),
  Object.freeze({type:'image',label:'صورة',icon:'i-image',container:false,splittable:false})
]);

export const STRUCTURED_CELL_TYPE                                        =Object.freeze({type:'table-cell',label:'خلية',icon:'i-grid',container:true,splittable:false});
const registeredTypes=Object.freeze([...STRUCTURED_BLOCK_TYPES,STRUCTURED_CELL_TYPE]);
const insertableTypes=Object.freeze(STRUCTURED_BLOCK_TYPES.map(item=>item.type));

export const STRUCTURED_CAPABILITIES = Object.freeze(Object.fromEntries(
  registeredTypes.map(item=>[item.type,Object.freeze({
    container:!!item.container,
    list:!!item.list,
    toggle:!!item.toggle,
    splittable:!!item.splittable
  })])
));

// Children are structural siblings of a block's editable body, never literal code.
export const STRUCTURED_ALLOWED_CHILDREN = Object.freeze(Object.fromEntries(
  registeredTypes.map(parent=>[parent.type,parent.type==='table'?Object.freeze(['table-cell']):parent.container?insertableTypes:Object.freeze([])])
));

export const STRUCTURED_TREE_SCHEMA = Object.freeze({
  id:'cep.structured-blocks.v1',
  version:1,
  blockTypes:Object.freeze(registeredTypes.map(item=>item.type)),
  // No Product logical-depth ceiling. Host memory/serialization limits are
  // physical errors; IDs, containment and cycle checks remain mandatory.
  maxDepth:null               ,
});

export function validateStructuredBlocks(blocks        ){
  const issues      =[],assetIds=new Set        ();
  if(!Array.isArray(blocks))return {ok:false,issues:[{code:'BLOCK_ARRAY_REQUIRED'}],maxDepth:0,assetIds};
  const seenIds=new Set        (),active=new Set         ([blocks]);
  const stack=[{blocks,index:0,depth:0,parent:null       }];
  let maxDepth=0;
  while(stack.length){
    const frame=stack[stack.length-1];
    if(frame.index===frame.blocks.length){active.delete(frame.blocks);stack.pop();continue;}
    const block=frame.blocks[frame.index++],{parent,depth}=frame;
    maxDepth=Math.max(maxDepth,depth);
    if(!block||typeof block!=='object'||Array.isArray(block)||typeof block.id!=='string'||!block.id){
      issues.push({code:'BLOCK_ID_REQUIRED',id:block?.id??null,depth});
    }else if(seenIds.has(block.id)){
      issues.push({code:'DUPLICATE_BLOCK_ID',id:block.id,depth});
    }else seenIds.add(block.id);
    if(!STRUCTURED_TREE_SCHEMA.blockTypes.includes(block?.type))issues.push({code:'UNSUPPORTED_BLOCK_TYPE',id:block?.id??null,type:block?.type??null,depth});
    if(block?.type==='number'&&block.listOrdinal!==undefined&&!Number.isSafeInteger(block.listOrdinal))
      issues.push({code:'INVALID_LIST_ORDINAL',id:block.id,depth});
    if(['h2','h3'].includes(block?.type)&&block.headingLevel!==undefined&&
      (!Number.isInteger(block.headingLevel)||block.headingLevel<1||block.headingLevel>6))
      issues.push({code:'INVALID_HEADING_LEVEL',id:block.id,depth});
    if(parent&&(!Object.hasOwn(STRUCTURED_ALLOWED_CHILDREN,parent.type)||!STRUCTURED_ALLOWED_CHILDREN[parent.type].includes(block?.type))){
      issues.push({code:'INVALID_CHILD_CONTAINMENT',id:block?.id??null,type:block?.type??null,parentId:parent.id,parentType:parent.type,depth});
    }
    if(block?.type==='table-cell'&&parent?.type!=='table')issues.push({code:'TABLE_CELL_CONTAINER_REQUIRED',id:block.id,depth});
    if(block?.type==='table'){
      const code=tableValidationIssue(block,seenIds);
      if(code)issues.push({code,id:block.id,depth});
    }
    if(block?.type==='image'){
      const code=imageValidationIssue(block);
      if(code)issues.push({code,id:block.id,depth});else assetIds.add(block.image.assetId);
    }
    const children=block?.children;
    if(children===undefined)continue;
    if(!Array.isArray(children)){issues.push({code:'INVALID_CHILDREN_SHAPE',id:block?.id??null,depth});continue;}
    if(active.has(children)){issues.push({code:'STRUCTURED_TREE_CYCLE',id:block?.id??null,depth});continue;}
    active.add(children);stack.push({blocks:children,index:0,depth:depth+1,parent:block});
  }
  return {ok:issues.length===0,issues,maxDepth,assetIds};
}
