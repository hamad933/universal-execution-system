import type {StructuredBlock} from '../structured.js';

export interface StructuredImage {
  version:1;
  assetId:string;
  alt:string;
  caption?:string;
  width?:number;
  rotation?:0|90|180|270;
  mirror?:boolean;
  alignment?:'start'|'center'|'end';
  crop?:{left:number;top:number;right:number;bottom:number};
}
export const assetIdPattern=/^sha256:[a-f0-9]{64}$/;

export function imageValidationIssue(block:StructuredBlock):string|null {
  const image=block.image;
  if(!image||image.version!==1||typeof image.assetId!=='string'||!assetIdPattern.test(image.assetId)||typeof image.alt!=='string'||
    (image.caption!==undefined&&typeof image.caption!=='string')||
    (image.width!==undefined&&(!Number.isFinite(image.width)||image.width<24||image.width>32768))||
    (image.rotation!==undefined&&![0,90,180,270].includes(image.rotation))||
    (image.mirror!==undefined&&typeof image.mirror!=='boolean')||
    (image.alignment!==undefined&&!['start','center','end'].includes(image.alignment)))return 'IMAGE_BLOCK_INVALID';
  if(image.crop!==undefined){
    if(!image.crop||typeof image.crop!=='object'||Array.isArray(image.crop))return 'IMAGE_CROP_INVALID';
    const {left,top,right,bottom}=image.crop;
    if(![left,top,right,bottom].every(value=>Number.isFinite(value)&&value>=0&&value<=1)||left+right>=1||top+bottom>=1)return 'IMAGE_CROP_INVALID';
  }
  return null;
}
