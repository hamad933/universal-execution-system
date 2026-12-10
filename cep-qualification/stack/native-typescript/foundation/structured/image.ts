import {contentPaneTrigger,type OpenContentPane} from './content-pane.js';
import {assetIdPattern,imageValidationIssue,type StructuredImage} from './image-schema.js';
import type {StructuredBlock} from '../structured.js';
import {createLocalPersistenceClient} from '../../adapters/persistence/local-persistence-client.js';
import {productText as T} from '../global/preferences/language-policy.js';
import {downloadLocalFile} from '../global/local-file-download.js';

export const imageMimeTypes=['image/png','image/jpeg','image/gif','image/webp'];
const partBytes=256*1024;
const portableImageType='application/vnd.cep.image';
const portableImageExtension='.cep-image';
const portableImageSignature=new TextEncoder().encode('CEPIMG1\n');
const portableImageManifestLimit=1024*1024;

export function isStructuredImageFile(file:File){
  return imageMimeTypes.includes(file.type)||file.type===portableImageType||file.name.toLowerCase().endsWith(portableImageExtension);
}

export function structuredImageImportMessage(code:string){
  if(code==='IMAGE_PORTABLE_DIGEST_MISMATCH')return T('محتوى الصورة لا يطابق الحزمة المحفوظة.','The image bytes do not match the saved package.');
  if(code==='IMAGE_PORTABLE_HEADER_INVALID'||code==='IMAGE_PORTABLE_MANIFEST_INVALID')return T('حزمة الصورة غير صالحة أو غير مكتملة.','The image package is invalid or incomplete.');
  return code;
}

export function structuredImageUrl(assetId:string){
  if(!assetIdPattern.test(assetId))throw Error('IMAGE_ASSET_ID_INVALID');
  return createLocalPersistenceClient().baseUrl+'/v1/structured-assets/'+encodeURIComponent(assetId);
}

export async function confirmClipboardAssets(blocks:readonly StructuredBlock[],{html='',document:doc=null,current=():boolean=>true}={}){
  const assetIds=new Set<string>(),pending=blocks.slice();
  while(pending.length){
    const block=pending.pop()!;
    if(block.type==='image'){
      if(!block.image||!assetIdPattern.test(block.image.assetId))throw Error('IMAGE_ASSET_ID_INVALID');
      assetIds.add(block.image.assetId);
    }
    if(Array.isArray(block.children))for(const child of block.children)pending.push(child);
  }
  const missing=new Set();
  for(const assetId of assetIds){
    const reply=await fetch(structuredImageUrl(assetId)+'?metadataOnly=true');
    if(reply.status===404){
      const result=await reply.json();if(result?.code!=='IMAGE_ASSET_NOT_READY')throw Error('IMAGE_ASSET_NOT_READY');
      missing.add(assetId);continue;
    }
    if(!reply.ok)throw Error('IMAGE_ASSET_NOT_READY');
    const metadata=await reply.json();
    if(metadata?.assetId!==assetId)throw Error('IMAGE_ASSET_IDENTITY_MISMATCH');
  }
  if(!missing.size)return;
  if(!html||!doc)throw Error('IMAGE_ASSET_NOT_READY');
  const template=doc.createElement('template');template.innerHTML=html;
  const originals=new Map();
  // Only clipboard-owned embedded bytes can hydrate missing canonical assets.
  // Verify every required digest before admitting any bytes to the provider.
  for(const image of template.content.querySelectorAll('img')){
    const claim=image.getAttribute('data-cep-image-asset')||'';
    if(claim&&!missing.has(claim))continue;
    const encoded=(image.getAttribute('src')||'').match(/^data:(image\/(?:png|jpeg|gif|webp));base64,([a-z0-9+/]+={0,2})$/i);
    if(!encoded)continue;
    const bytes=Uint8Array.from(atob(encoded[2]),character=>character.charCodeAt(0));
    const digest='sha256:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),value=>value.toString(16).padStart(2,'0')).join('');
    if(claim&&claim!==digest)throw Error('IMAGE_PORTABLE_DIGEST_MISMATCH');
    if(missing.has(digest))originals.set(digest,new Blob([bytes],{type:encoded[1].toLowerCase()}));
  }
  for(const id of missing)if(!originals.has(id))throw Error('IMAGE_ASSET_NOT_READY');
  for(const [id,blob] of originals){
    if(!current())throw Error('IMAGE_INSERT_TARGET_CHANGED');
    const stored=await storeStructuredImage(blob,{expectedAssetId:id,current});
    if(stored.image?.assetId!==id)throw Error('IMAGE_ASSET_IDENTITY_MISMATCH');
    const reply=await fetch(structuredImageUrl(id)+'?metadataOnly=true');
    if(!reply.ok)throw Error('IMAGE_ASSET_NOT_READY');
    if((await reply.json())?.assetId!==id)throw Error('IMAGE_ASSET_IDENTITY_MISMATCH');
  }
}

export async function resolvePortableClipboardImages(html:string,doc:Document,files:readonly File[]=[],{current=():boolean=>true}={}){
  const template=doc.createElement('template');
  template.innerHTML=html;
  const sourceImages=[...template.content.querySelectorAll('img')];
  const uploads=new Map<string,()=>Promise<StructuredBlock>>();
  const key=(image:HTMLImageElement)=>JSON.stringify([image.getAttribute('src')||'',image.getAttribute('data-cep-image-asset')||'']);
  for(const image of sourceImages){
    const identity=key(image),source=image.getAttribute('src')||'',assetId=image.getAttribute('data-cep-image-asset')||'';
    if(uploads.has(identity))continue;
    const encoded=source.match(/^data:(image\/(?:png|jpeg|gif|webp));base64,([a-z0-9+/]+={0,2})$/i);
    if(encoded){
      const blob=new Blob([Uint8Array.from(atob(encoded[2]),character=>character.charCodeAt(0))],{type:encoded[1].toLowerCase()});
      uploads.set(identity,()=>storeStructuredImage(blob,{expectedAssetId:assetIdPattern.test(assetId)?assetId:null,current}));
    }else if(assetIdPattern.test(assetId)&&source===structuredImageUrl(assetId)){
      uploads.set(identity,async()=>{
        const reply=await fetch(source+'?metadataOnly=true');
        if(!reply.ok)throw Error('IMAGE_ASSET_NOT_READY');
        if((await reply.json())?.assetId!==assetId)throw Error('IMAGE_ASSET_IDENTITY_MISMATCH');
        return {id:crypto.randomUUID(),type:'image',image:{version:1,assetId,alt:''}};
      });
    }else if(sourceImages.length===1&&files.length===1){
      uploads.set(identity,()=>storeStructuredImage(files[0],{expectedAssetId:assetIdPattern.test(assetId)?assetId:null,current}));
    }else throw Error('IMAGE_CLIPBOARD_BYTES_REQUIRED');
  }
  const resolved=new Map<string,StructuredBlock>();
  for(const [source,upload] of uploads){if(!current())throw Error('IMAGE_INSERT_TARGET_CHANGED');resolved.set(source,await upload());}
  if(!current())throw Error('IMAGE_INSERT_TARGET_CHANGED');
  return (source:HTMLImageElement):StructuredBlock=>{
    const loaded=resolved.get(key(source));
    if(!loaded?.image)throw Error('IMAGE_CLIPBOARD_BYTES_REQUIRED');
    return {...loaded,id:crypto.randomUUID(),image:{...loaded.image,alt:source.alt||''}};
  };
}

export async function embedPortableClipboardImages(html:string,doc:Document){
  if(!html.includes('data-cep-image-asset='))return html;
  const template=doc.createElement('template'),cache=new Map<string,Promise<string>>();
  template.innerHTML=html;
  for(const image of template.content.querySelectorAll<HTMLImageElement>('img[data-cep-image-asset]')){
    const assetId=image.dataset.cepImageAsset||'';
    const url=structuredImageUrl(assetId);
    if(!cache.has(assetId))cache.set(assetId,(async()=>{
      const response=await fetch(url);
      if(!response.ok)throw Error('IMAGE_ASSET_NOT_READY');
      const file=await response.blob();
      if(!imageMimeTypes.includes(file.type))throw Error('IMAGE_FORMAT_UNSUPPORTED');
      return 'data:'+file.type+';base64,'+base64(new Uint8Array(await file.arrayBuffer()));
    })());
    image.src=await cache.get(assetId)!;
  }
  return template.innerHTML;
}

function base64(bytes:Uint8Array){
  let result='';
  for(let offset=0;offset<bytes.length;offset+=0x8000)result+=String.fromCharCode(...bytes.subarray(offset,offset+0x8000));
  return btoa(result);
}

export async function storeStructuredImage(file:Blob,{alt='',expectedAssetId=null,current=():boolean=>true}={}):Promise<StructuredBlock>{
  if(!imageMimeTypes.includes(file.type))throw Error('IMAGE_FORMAT_UNSUPPORTED');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  const assetId='sha256:'+Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,'0')).join('');
  if(expectedAssetId&&assetId!==expectedAssetId)throw Error('IMAGE_PORTABLE_DIGEST_MISMATCH');
  let bitmap:ImageBitmap;
  try{bitmap=await createImageBitmap(file,{imageOrientation:'none'});}catch{throw Error('IMAGE_DECODE_FAILED');}
  const {width,height}=bitmap;bitmap.close();
  const client=createLocalPersistenceClient();
  const call=async(route:string,payload:object)=>{
    const receipt=await client.request('POST','/v1/structured-assets/'+route,{assetId,...payload});
    if(receipt?.ok!==true||receipt.assetId!==assetId)throw Error(receipt?.code||'IMAGE_ASSET_STORAGE_UNAVAILABLE');
    return receipt;
  };
  // Decode/hash is nonmutating. A vanished target must not begin a provider write.
  if(!current())throw Error('IMAGE_INSERT_TARGET_CHANGED');
  let receipt=await call('begin',{mime:file.type,byteLength:file.size,width,height});
  if(!receipt.ready){
    const start=Number(receipt.nextOffset);
    if(!Number.isSafeInteger(start)||start<0||start>file.size||start!==file.size&&start%partBytes!==0)throw Error('IMAGE_ASSET_RESUME_OFFSET_INVALID');
    for(let offset=start;offset<file.size;offset+=partBytes){
      const part=bytes.subarray(offset,offset+partBytes);
      receipt=await call('chunk',{offset,base64:base64(part)});
      if(receipt.nextOffset<offset+part.length||receipt.nextOffset>file.size)throw Error('IMAGE_ASSET_CHUNK_ACK_INVALID');
    }
    receipt=await call('finalize',{});
  }
  if(receipt.ready!==true)throw Error('IMAGE_ASSET_ACK_INVALID');
  return {id:crypto.randomUUID(),type:'image',image:{version:1,assetId,alt}};
}

export async function encodePortableImage(image:StructuredImage){
  const response=await fetch(structuredImageUrl(image.assetId));
  if(!response.ok)throw Error('IMAGE_ASSET_NOT_READY');
  const original=await response.blob();
  if(!imageMimeTypes.includes(original.type))throw Error('IMAGE_FORMAT_UNSUPPORTED');
  const manifest=new TextEncoder().encode(JSON.stringify({image,mime:original.type,byteLength:original.size}));
  if(manifest.length>portableImageManifestLimit)throw Error('IMAGE_PORTABLE_MANIFEST_TOO_LARGE');
  const length=new ArrayBuffer(4);
  new DataView(length).setUint32(0,manifest.length);
  return new Blob([portableImageSignature,length,manifest,original],{type:portableImageType});
}

export async function loadStructuredImageFile(file:File,{current=():boolean=>true}={}):Promise<StructuredBlock>{
  if(file.type!==portableImageType&&!file.name.toLowerCase().endsWith(portableImageExtension))return storeStructuredImage(file,{alt:file.name,current});
  const prefixLength=portableImageSignature.length+4;
  const prefix=new Uint8Array(await file.slice(0,prefixLength).arrayBuffer());
  if(prefix.length!==prefixLength||!portableImageSignature.every((byte,index)=>prefix[index]===byte))throw Error('IMAGE_PORTABLE_HEADER_INVALID');
  const length=new DataView(prefix.buffer).getUint32(portableImageSignature.length),offset=prefixLength+length;
  if(!length||length>portableImageManifestLimit||offset>=file.size)throw Error('IMAGE_PORTABLE_MANIFEST_INVALID');
  let manifest;
  try{manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.slice(prefixLength,offset).arrayBuffer()));}
  catch{throw Error('IMAGE_PORTABLE_MANIFEST_INVALID');}
  if(!manifest||Object.keys(manifest).length!==3||!imageMimeTypes.includes(manifest.mime)||manifest.byteLength!==file.size-offset||
    !manifest.image||Object.keys(manifest.image).some(key=>!['version','assetId','alt','caption','width','rotation','mirror','alignment','crop'].includes(key))||
    manifest.image.crop&&Object.keys(manifest.image.crop).length!==4||
    imageValidationIssue({id:'portable',type:'image',image:manifest.image}))throw Error('IMAGE_PORTABLE_MANIFEST_INVALID');
  const original=file.slice(offset,file.size,manifest.mime),image=manifest.image as StructuredImage;
  const block=await storeStructuredImage(original,{alt:image.alt,expectedAssetId:image.assetId,current});
  return {...block,image};
}

export function chooseStructuredImage(doc:Document,{portable=false}={}){
  return new Promise<File|null>(resolve=>{
    const input=doc.createElement('input');input.type='file';input.accept=imageMimeTypes.join(',');input.hidden=true;
    if(portable)input.accept+=','+portableImageExtension;
    const done=(file:File|null)=>{input.remove();resolve(file);};
    input.addEventListener('change',()=>done(input.files?.[0]||null),{once:true});
    input.addEventListener('cancel',()=>done(null),{once:true});
    doc.body.append(input);input.click();
  });
}

function imageGeometry(value:StructuredImage,width:number,height:number){
  const {left=0,top=0,right=0,bottom=0}=value.crop||{},angle=value.rotation||0;
  const croppedWidth=width*(1-left-right),croppedHeight=height*(1-top-bottom),swapped=angle%180!==0;
  return {left,top,right,bottom,angle,croppedWidth,croppedHeight,
    visibleWidth:swapped?croppedHeight:croppedWidth,visibleHeight:swapped?croppedWidth:croppedHeight};
}

export function renderStructuredImage(doc:Document,block:StructuredBlock,editable:boolean,{preview=false}={}){
  const value=block.image!,figure=doc.createElement('figure'),frame=doc.createElement('div'),window=doc.createElement('span'),image=doc.createElement('img');
  figure.className='structured-image';figure.dataset.structuredImage=block.id;
  figure.dataset.imageAlignment=value.alignment||'start';
  frame.className='structured-image-frame';
  window.className='structured-image-crop-window';
  if(value.width&&!preview)frame.style.width=value.width+'px';
  if(preview){figure.classList.add('structured-image-preview');figure.removeAttribute('data-structured-image');}
  image.alt=value.alt;image.decoding='async';image.loading='lazy';image.draggable=false;image.crossOrigin='anonymous';
  image.src=structuredImageUrl(value.assetId);
  const status=doc.createElement('output');
  status.textContent=T('تعذر عرض الصورة','Image unavailable');status.hidden=true;status.setAttribute('role','status');
  image.addEventListener('error',()=>{status.hidden=false;},{once:true});
  const resize=()=>{
    if(!image.naturalWidth||!image.naturalHeight)return;
    const {left,top,right,bottom,angle,visibleWidth,visibleHeight}=imageGeometry(value,image.naturalWidth,image.naturalHeight);
    window.dataset.imageGeometry='settled';window.style.aspectRatio=visibleWidth+'/'+visibleHeight;
    if(preview)frame.style.setProperty('--image-preview-ratio',String(visibleWidth/visibleHeight));
    else if(!value.width)frame.style.width=visibleWidth+'px';
    image.style.width=(100*image.naturalWidth/visibleWidth)+'%';
    image.style.transform='translate(-50%, -50%) scaleX('+(value.mirror?-1:1)+') rotate('+angle+'deg) translate('+((right-left)*50)+'%, '+((bottom-top)*50)+'%)';
    status.hidden=true;
  };
  image.addEventListener('load',resize,{once:true});if(image.complete)resize();
  window.append(image);frame.append(window,status);figure.append(frame);
  if(!preview)figure.append(contentPaneTrigger(doc,editable?T('أدوات الصورة','Image tools'):T('معاينة الصورة','Preview image'),'image'));
  if(editable){
    const grip=doc.createElement('button');
    grip.type='button';grip.className='structured-image-resize';grip.dataset.imageResize='true';
    grip.setAttribute('aria-label',T('تغيير عرض الصورة','Resize image'));grip.title=grip.getAttribute('aria-label')!;
    grip.dataset.imageResizeEdge='end-bottom';frame.append(grip);
    for(const edge of ['left','right','top','bottom','left-top','right-top','start-bottom']){
      const extra=grip.cloneNode(true) as HTMLButtonElement;extra.dataset.imageResizeEdge=edge;extra.setAttribute('aria-label',T('تغيير حجم الصورة','Resize image')+' '+edge);extra.title=extra.getAttribute('aria-label');extra.tabIndex=-1;frame.append(extra);
    }
  }
  if(value.caption){const caption=doc.createElement('figcaption');caption.textContent=value.caption;figure.append(caption);}
  return figure;
}

function renderImagePane(doc:Document,value:StructuredImage,editable:boolean){
  const panel=doc.createElement('div'),preview=doc.createElement('button');preview.type='button';preview.className='btn';preview.dataset.imageAction='preview';preview.textContent=T('معاينة الصورة','Preview image');panel.append(preview);
  if(editable){
    const cropAction=doc.createElement('button');cropAction.type='button';cropAction.className='btn';cropAction.dataset.imageAction='crop-direct';cropAction.textContent=T('قص مباشر','Crop on image');panel.append(cropAction);
    const menu=doc.createElement('details'),summary=doc.createElement('summary'),controls=doc.createElement('div');
    menu.dataset.imageSettings='';
    summary.textContent=T('إعدادات الصورة','Image settings');controls.className='structured-image-settings';
    for(const [field,label] of [['alt',T('نص بديل','Alternative text')],['caption',T('تعليق','Caption')],['width',T('عرض الصورة','Image width')]]){
      const row=doc.createElement('label'),input=doc.createElement('input');
      row.textContent=label;input.dataset.imageField=field;input.value=String(value[field]??'');input.dir='auto';
      if(field==='width'){input.type='number';input.min='24';input.max='32768';input.step='1';}
      row.append(input);controls.append(row);
    }
    const alignment=doc.createElement('label'),position=doc.createElement('select');
    alignment.textContent=T('محاذاة الصورة','Image alignment');position.dataset.imageField='alignment';
    for(const [key,label] of [['start',T('البداية','Start')],['center',T('الوسط','Center')],['end',T('النهاية','End')]])position.add(new Option(label,key));
    position.value=value.alignment||'start';alignment.append(position);controls.append(alignment);
    const crop=doc.createElement('details'),cropTitle=doc.createElement('summary'),cropFields=doc.createElement('div');
    crop.className='structured-image-crop';cropTitle.textContent=T('قص الصورة','Crop image');
    cropFields.className='structured-image-crop-fields';
    for(const [edge,label] of [['top',T('الأعلى','Top')],['right',T('اليمين','Right')],['bottom',T('الأسفل','Bottom')],['left',T('اليسار','Left')]]){
      const row=doc.createElement('label'),input=doc.createElement('input');
      row.textContent=label+' (%)';input.dataset.imageField='crop-'+edge;input.type='number';input.min='0';input.max='99';input.step='1';input.value=String(Math.round((value.crop?.[edge]||0)*100));row.append(input);cropFields.append(row);
    }
    crop.append(cropTitle,cropFields);controls.append(crop);
    const actions=doc.createElement('div');actions.className='structured-image-actions';
    for(const [command,label] of [
      ['rotate',T('تدوير يمينًا','Rotate right')],['mirror',T('عكس أفقي','Flip horizontally')],['reset',T('إعادة العرض الأصلي','Reset presentation')],
      ['replace',T('استبدال الصورة','Replace image')],['copy',T('نسخ الأصل كصورة','Copy source image')],['copy-presentation',T('نسخ كما تظهر','Copy as shown')],['download',T('حفظ الأصل','Save original')],
      ['download-portable',T('حفظ حزمة الصورة','Save image package')]
    ]){
      const button=doc.createElement('button');
      button.type='button';button.className='btn';button.dataset.imageAction=command;button.textContent=label;actions.append(button);
    }
    controls.append(actions);menu.append(summary,controls);menu.open=true;panel.append(menu);
  }
  return panel;
}

export async function copyStructuredImage(assetId:string,presentation?:StructuredImage){
  if(typeof ClipboardItem==='undefined'||!navigator.clipboard?.write)throw Error('IMAGE_CLIPBOARD_UNAVAILABLE');
  const image=fetch(structuredImageUrl(assetId)).then(async response=>{
    if(!response.ok)throw Error('IMAGE_ASSET_NOT_READY');
    const blob=await response.blob();
    if(blob.type==='image/png'&&!presentation)return blob;
    const bitmap=await createImageBitmap(blob);
    try{
      const geometry=imageGeometry(presentation||{version:1,assetId,alt:''},bitmap.width,bitmap.height);
      const canvas=new OffscreenCanvas(Math.max(1,Math.round(geometry.visibleWidth)),Math.max(1,Math.round(geometry.visibleHeight))),context=canvas.getContext('2d')!;
      context.translate(canvas.width/2,canvas.height/2);
      if(presentation?.mirror)context.scale(-1,1);
      context.rotate(geometry.angle*Math.PI/180);
      const {croppedWidth,croppedHeight,left,top}=geometry;
      context.drawImage(bitmap,left*bitmap.width,top*bitmap.height,croppedWidth,croppedHeight,-croppedWidth/2,-croppedHeight/2,croppedWidth,croppedHeight);
      return canvas.convertToBlob({type:'image/png'});
    }finally{bitmap.close();}
  });
  await navigator.clipboard.write([new ClipboardItem({'image/png':image})]);
}


type StructuredImageBinding={
  signal:AbortSignal;editable:()=>boolean;lookup:(id:string)=>StructuredBlock|undefined;
  update:(id:string,next:StructuredImage,expectedAsset:string)=>void;status:(code:string)=>void;
  preview:(block:StructuredBlock)=>void;openPane?:OpenContentPane;
};
export function bindStructuredImages(root:HTMLElement,{signal,editable,lookup,update,status,preview,openPane}:StructuredImageBinding){
  const targetImage=(target:Element)=>{
    const card=target.closest<HTMLElement>('[data-structured-image]');
    const block=card&&lookup(card.dataset.structuredImage!);
    return block?.type==='image'&&block.image?{block,value:block.image}:null;
  };
  let activeCrop=null;
  const openDirectCrop=(entity)=>{
    activeCrop?.(false);
    const {block,value}=entity,figure=root.querySelector<HTMLElement>('[data-structured-image="'+CSS.escape(block.id)+'"]'),frame=figure?.querySelector<HTMLElement>('.structured-image-frame'),viewport=frame?.querySelector<HTMLElement>('.structured-image-crop-window'),image=viewport?.querySelector('img');
    if(!image?.naturalWidth||!image.naturalHeight||!frame.offsetWidth||!editable()){status('IMAGE_CROP_SOURCE_UNAVAILABLE');return;}
    const snapshot=JSON.stringify(value),priorWindow=viewport.getAttribute('style'),priorImage=image.getAttribute('style'),priorFrame=frame.getAttribute('style'),lifetime=new AbortController(),doc=root.ownerDocument;
    const crop={left:0,top:0,right:0,bottom:0,...value.crop};let finished=false,drag=null;
    const sourceWidth=frame.offsetWidth;
    // Editing is in original-image coordinates; rotation/mirroring are retained in the recipe.
    frame.style.width=sourceWidth+'px';viewport.style.aspectRatio=image.naturalWidth+'/'+image.naturalHeight;
    image.style.width='100%';image.style.transform='translate(-50%, -50%)';figure.dataset.imageCropEditing='true';
    const guide=doc.createElement('div');guide.className='structured-image-crop-guide';guide.dataset.imageCropGuide='';
    const outline=doc.createElement('div');outline.className='structured-image-crop-outline';guide.append(outline);
    const tools=doc.createElement('div');tools.className='structured-image-crop-commands';tools.dataset.imageCropCommands='';
    const label=doc.createElement('span');label.textContent=T('تحديد القص على الصورة الأصلية','Crop bounds on original image');tools.append(label);
    const apply=doc.createElement('button'),cancel=doc.createElement('button');
    for(const [button,id,title] of [[apply,'apply',T('تطبيق القص','Apply crop')],[cancel,'cancel',T('إلغاء','Cancel')]] as const){button.type='button';button.className='btn';button.dataset.imageCropCommand=id;button.textContent=title;tools.append(button);}
    const redraw=()=>{outline.style.left=(crop.left*100)+'%';outline.style.top=(crop.top*100)+'%';outline.style.right=(crop.right*100)+'%';outline.style.bottom=(crop.bottom*100)+'%';};
    const restoreAttr=(element,name,prior)=>{if(prior===null)element.removeAttribute(name);else element.setAttribute(name,prior);};
    const current=()=>!signal.aborted&&editable()&&root.contains(figure)&&lookup(block.id)?.type==='image'&&JSON.stringify(lookup(block.id)?.image)===snapshot;
    const finish=(commit)=>{
      if(finished)return;finished=true;lifetime.abort();guide.remove();tools.remove();delete figure.dataset.imageCropEditing;restoreAttr(viewport,'style',priorWindow);restoreAttr(image,'style',priorImage);restoreAttr(frame,'style',priorFrame);if(activeCrop===finish)activeCrop=null;
      if(commit){try{if(!current())throw Error('IMAGE_EDIT_TARGET_CHANGED');const next={...value,crop:{...crop}};if(imageValidationIssue({...block,image:next}))throw Error('IMAGE_CROP_INVALID');if(JSON.stringify(value.crop||{left:0,top:0,right:0,bottom:0})!==JSON.stringify(crop))update(block.id,next,value.assetId);}catch(error){status(error.message);}}
      root.querySelector<HTMLElement>('[data-structured-image="'+CSS.escape(block.id)+'"] [data-structured-object-trigger=image]')?.focus({preventScroll:true});
    };
    activeCrop=finish;
    const change=(edge,dx,dy,from)=>{const minX=Math.min(.99,Math.max(.01,1/image.naturalWidth)),minY=Math.min(.99,Math.max(.01,1/image.naturalHeight));if(edge.includes('left'))crop.left=Math.max(0,Math.min(1-from.right-minX,from.left+dx));if(edge.includes('right'))crop.right=Math.max(0,Math.min(1-from.left-minX,from.right-dx));if(edge.includes('top'))crop.top=Math.max(0,Math.min(1-from.bottom-minY,from.top+dy));if(edge.includes('bottom'))crop.bottom=Math.max(0,Math.min(1-from.top-minY,from.bottom-dy));redraw();};
    for(const edge of ['left','right','top','bottom','left-top','right-top','left-bottom','right-bottom']){
      const handle=doc.createElement('button');handle.type='button';handle.className='structured-image-crop-handle';handle.dataset.imageCropEdge=edge;handle.setAttribute('aria-label',T('تعديل حد القص','Adjust crop edge')+' '+edge);outline.append(handle);
      handle.addEventListener('pointerdown',event=>{if(event.button!==0||!current())return;event.preventDefault();event.stopPropagation();const rect=guide.getBoundingClientRect();if(!rect.width||!rect.height)return;drag={id:event.pointerId,x:event.clientX,y:event.clientY,rect,from:{...crop},edge};handle.setPointerCapture(event.pointerId);},{signal:lifetime.signal});
      handle.addEventListener('pointermove',event=>{if(!drag||drag.id!==event.pointerId||drag.edge!==edge)return;event.preventDefault();event.stopPropagation();change(edge,(event.clientX-drag.x)/drag.rect.width,(event.clientY-drag.y)/drag.rect.height,drag.from);},{signal:lifetime.signal});
      handle.addEventListener('pointerup',event=>{if(drag?.id===event.pointerId){drag=null;event.stopPropagation();}},{signal:lifetime.signal});
      handle.addEventListener('pointercancel',()=>{if(drag){Object.assign(crop,drag.from);drag=null;redraw();}},{signal:lifetime.signal});
      handle.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;event.preventDefault();event.stopPropagation();const step=event.shiftKey ? .05 : .01;change(edge,event.key==='ArrowLeft'?-step:event.key==='ArrowRight'?step:0,event.key==='ArrowUp'?-step:event.key==='ArrowDown'?step:0,{...crop});},{signal:lifetime.signal});
    }
    // Claim only crop controls, never an editor's native text/IME input.
    guide.addEventListener('pointerdown',event=>event.stopPropagation(),{signal:lifetime.signal});
    tools.addEventListener('pointerdown',event=>event.stopPropagation(),{signal:lifetime.signal});
    apply.addEventListener('click',event=>{event.stopPropagation();finish(true);},{signal:lifetime.signal});
    cancel.addEventListener('click',event=>{event.stopPropagation();finish(false);},{signal:lifetime.signal});
    doc.addEventListener('keydown',event=>{if(event.key==='Escape'&&!event.isComposing){event.preventDefault();event.stopImmediatePropagation();finish(false);}},{capture:true,signal:lifetime.signal});
    signal.addEventListener('abort',()=>finish(false),{once:true,signal:lifetime.signal});
    viewport.append(guide);figure.append(tools);redraw();outline.querySelector('button')?.focus({preventScroll:true});
  };
  const changeField=(event:Event,entity:ReturnType<typeof targetImage>)=>{
    const input=event.target as HTMLInputElement,field=input.dataset.imageField;if(!field)return;
    if(!entity||!editable())return;
    const {block,value}=entity,next={...value};
    const cropEdge=field.startsWith('crop-')?field.slice(5):null;
    try{
      if(field==='width')next.width=input.value?Number(input.value):undefined;
      else if(field==='alt'||field==='caption')next[field]=input.value;
      else if(field==='alignment')next.alignment=input.value as StructuredImage['alignment'];
      else if(cropEdge){
        if(!input.value||!input.validity.valid)throw Error('IMAGE_CROP_INVALID');
        next.crop={...value.crop||{top:0,right:0,bottom:0,left:0},[cropEdge]:Number(input.value)/100};
      }
      update(block.id,next,value.assetId);
    }catch(error){
      if(cropEdge)input.value=String(Math.round((value.crop?.[cropEdge]||0)*100));
      status(error.message);
    }
  };
  const invoke=(event:Event,entity:ReturnType<typeof targetImage>,handle?:ReturnType<OpenContentPane>)=>{
    const button=(event.target as Element)?.closest<HTMLElement>('[data-image-action]');
    if(!entity||!button)return;
    const {block,value}=entity,action=button!.dataset.imageAction;
    if(action!=='preview'&&!editable())return;
    event.preventDefault();event.stopPropagation();
    handle?.close(true);
    if(action==='preview'){preview(block);return;}
    if(action==='crop-direct'){openDirectCrop(entity);return;}
    void (async()=>{
      if(action==='copy'||action==='copy-presentation'){await copyStructuredImage(value.assetId,action==='copy-presentation'?value:undefined);return;}
      if(action==='download-portable'){
        const packageFile=await encodePortableImage(value);
        downloadLocalFile(root.ownerDocument,packageFile,'cep-image'+portableImageExtension);
        return;
      }
      if(action==='download'){
        const response=await fetch(structuredImageUrl(value.assetId));
        if(!response.ok)throw Error('IMAGE_ASSET_NOT_READY');
        const file=await response.blob();
        downloadLocalFile(root.ownerDocument,file,'cep-image.'+file.type.split('/')[1]);
        return;
      }
      if(action==='replace'){
        const file=await chooseStructuredImage(root.ownerDocument);
        if(!file)return;
        const asset=await storeStructuredImage(file,{alt:value.alt});
        if(signal.aborted||!editable()||lookup(block.id)!==block)throw Error('IMAGE_REPLACEMENT_CANCELLED');
        update(block.id,{...value,assetId:asset.image!.assetId},value.assetId);
        return;
      }
      if(action==='reset'){const {width,rotation,crop,mirror,alignment,...original}=value;update(block.id,original,value.assetId);return;}
      if(action==='mirror'){update(block.id,{...value,mirror:!value.mirror},value.assetId);return;}
      if(action==='rotate')update(block.id,{...value,rotation:(((value.rotation||0)+90)%360) as StructuredImage['rotation']},value.assetId);
    })().catch(error=>status(error.message));
  };

  root.addEventListener('click',event=>{
    const anchor=(event.target as Element).closest<HTMLElement>('[data-structured-object-trigger=image]');if(!anchor)return;
    const entity=targetImage(anchor);if(!entity)return;event.preventDefault();event.stopPropagation();
    if(!editable()){preview(entity.block);return;}
    if(!openPane){status('STRUCTURED_CONTEXT_PANE_UNAVAILABLE');return;}
    const {block,value}=entity,content=renderImagePane(root.ownerDocument,value,true),lifetime=new AbortController();
    let handle:ReturnType<OpenContentPane>=null;
    const current=()=>{if(!root.contains(anchor)||lookup(block.id)!==block||!editable()){status('IMAGE_EDIT_TARGET_CHANGED');handle?.close(false);return null;}return entity;};
    content.addEventListener('change',event=>changeField(event,current()),{signal:lifetime.signal});
    content.addEventListener('click',event=>{if((event.target as Element).closest('[data-image-action]'))invoke(event,current(),handle);},{signal:lifetime.signal});
    handle=openPane({anchor,blockId:block.id,title:T('أدوات الصورة','Image tools'),owner:'StructuredImageOwner',content,signal:lifetime.signal,onClose:()=>lifetime.abort()});
    if(!handle)lifetime.abort();else signal.addEventListener('abort',()=>handle?.close(false),{once:true,signal:lifetime.signal});
  },{signal,capture:true});
  root.addEventListener('keydown',event=>{
    const handle=(event.target as HTMLElement).closest<HTMLElement>('[data-image-resize]'),entity=handle&&targetImage(handle);
    if(!handle||!entity||!editable()||!['ArrowLeft','ArrowRight','Home'].includes(event.key))return;
    event.preventDefault();event.stopImmediatePropagation();
    const frame=handle.closest<HTMLElement>('.structured-image-frame')!,rtl=getComputedStyle(frame).direction==='rtl';
    const width=event.key==='Home'?undefined:Math.max(24,Math.min(32768,frame.offsetWidth+(event.key==='ArrowRight'?1:-1)*(rtl?-8:8)));
    try{
      update(entity.block.id,{...entity.value,width},entity.value.assetId);
      root.querySelector<HTMLElement>('[data-structured-image="'+CSS.escape(entity.block.id)+'"] [data-image-resize]')?.focus({preventScroll:true});
    }catch(error){status(error.message);}
  },{signal,capture:true});
  root.addEventListener('pointerdown',event=>{
    const handle=(event.target as HTMLElement).closest<HTMLElement>('[data-image-resize]'),entity=handle&&targetImage(handle);
    if(!handle||!entity||!editable()||event.button!==0||handle.closest('[data-image-crop-editing]'))return;
    event.preventDefault();event.stopImmediatePropagation();
    const frame=handle.closest<HTMLElement>('.structured-image-frame')!,initial=frame.offsetWidth;
    const zoom=initial?frame.getBoundingClientRect().width/initial:1;
    const prior=frame.style.width,gesture=new AbortController(),rtl=getComputedStyle(frame).direction==='rtl',edge=handle.dataset.imageResizeEdge==='end-bottom'?(rtl?'left-bottom':'right-bottom'):handle.dataset.imageResizeEdge==='start-bottom'?(rtl?'right-bottom':'left-bottom'):handle.dataset.imageResizeEdge||'right-bottom',pointer=event.pointerId,ratio=initial/Math.max(1,frame.offsetHeight);
    let width=initial;
    const finish=(commit:boolean)=>{
      gesture.abort();frame.style.width=prior;
      if(handle.hasPointerCapture(pointer))handle.releasePointerCapture(pointer);
      if(commit&&Math.abs(width-initial)>=1)try{if(signal.aborted||!editable()||lookup(entity.block.id)?.image!==entity.value)throw Error('IMAGE_EDIT_TARGET_CHANGED');update(entity.block.id,{...entity.value,width},entity.value.assetId);}catch(error){status(error.message);}
    };
    handle.setPointerCapture(pointer);
    handle.addEventListener('pointermove',move=>{
      if(move.pointerId!==pointer)return;
      const dx=(move.clientX-event.clientX)/(zoom||1),dy=(move.clientY-event.clientY)/(zoom||1),horizontal=edge.includes('left')?-dx:edge.includes('right')?dx:0,vertical=edge.includes('top')?-dy*ratio:edge.includes('bottom')?dy*ratio:0,delta=edge.includes('-')?(Math.abs(horizontal)>=Math.abs(vertical)?horizontal:vertical):horizontal||vertical;width=Math.max(24,Math.min(32768,Math.round(initial+delta)));frame.style.width=width+'px';
    },{signal:gesture.signal});
    handle.addEventListener('pointerup',up=>{if(up.pointerId===pointer)finish(true);},{signal:gesture.signal});
    handle.addEventListener('pointercancel',()=>finish(false),{signal:gesture.signal});
    root.ownerDocument.addEventListener('keydown',key=>{if(key.key==='Escape'){key.preventDefault();key.stopImmediatePropagation();finish(false);}},{signal:gesture.signal,capture:true});
    signal.addEventListener('abort',()=>finish(false),{signal:gesture.signal,once:true});
  },{signal,capture:true});
}
