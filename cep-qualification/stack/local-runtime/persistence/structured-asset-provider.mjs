import {createHash} from 'node:crypto';
import {validateStructuredPng} from './structured-png-validation.mjs';

const mimeTypes=new Set(['image/png','image/jpeg','image/webp','image/gif']);
const maxChunkBytes=256*1024;
const fail=code=>{throw Object.assign(Error(code),{status:422,code});};
const validId=value=>typeof value==='string'&&/^sha256:[a-f0-9]{64}$/.test(value);
const supportedDimensions=(width,height)=>Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>0&&height>0&&width<=32768&&height<=32768&&width*height<=134217728;

function imageHeader(bytes){
  if(bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.readUInt32BE(8)===13&&bytes.toString('ascii',12,16)==='IHDR')return {mime:'image/png',width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)};
  const gif=bytes.toString('ascii',0,6);
  if(bytes.length>=13&&(gif==='GIF87a'||gif==='GIF89a'))return {mime:'image/gif',width:bytes.readUInt16LE(6),height:bytes.readUInt16LE(8)};
  if(bytes.length>=16&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'){
    const format=bytes.toString('ascii',12,16);
    if(format==='VP8X'&&bytes.length>=30)return {mime:'image/webp',width:bytes.readUIntLE(24,3)+1,height:bytes.readUIntLE(27,3)+1,declaredBytes:bytes.readUInt32LE(4)+8};
    if(format==='VP8L'&&bytes.length>=25&&bytes[20]===0x2f){
      const size=bytes.readUInt32LE(21);
      return {mime:'image/webp',width:(size&0x3fff)+1,height:((size>>>14)&0x3fff)+1,declaredBytes:bytes.readUInt32LE(4)+8};
    }
    if(format==='VP8 '&&bytes.length>=30&&bytes[23]===0x9d&&bytes[24]===1&&bytes[25]===0x2a)return {mime:'image/webp',width:bytes.readUInt16LE(26)&0x3fff,height:bytes.readUInt16LE(28)&0x3fff,declaredBytes:bytes.readUInt32LE(4)+8};
  }
  if(bytes[0]===0xff&&bytes[1]===0xd8){
    for(let index=2;index+4<bytes.length;){
      if(bytes[index++]!==0xff)break;
      while(bytes[index]===0xff)index++;
      const marker=bytes[index++],length=bytes.readUInt16BE(index);
      if(length<2||index+length>bytes.length)break;
      if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&length>=8)return {mime:'image/jpeg',height:bytes.readUInt16BE(index+3),width:bytes.readUInt16BE(index+5)};
      if(marker===0xda||marker===0xd9)break;
      index+=length;
    }
  }
  return null;
}
const pngEnd=Buffer.from([0,0,0,0,73,69,78,68,174,66,96,130]);
const hasTrailer=(mime,bytes)=>mime==='image/png'?bytes.subarray(-12).equals(pngEnd):mime==='image/jpeg'?bytes.at(-2)===0xff&&bytes.at(-1)===0xd9:mime==='image/gif'?bytes.at(-1)===0x3b:true;

export class StructuredAssetProvider {
  #finalizing=new Map();
  constructor(db){this.db=db;}
  descriptor(){return {owner:'StructuredAssetProvider',media:[...mimeTypes],maxChunkBytes,storage:'ORIGINAL_SQLITE_IMMUTABLE_CHUNKS'};}
  manifest(assetId){
    if(!validId(assetId))fail('IMAGE_ASSET_ID_INVALID');
    return this.db.prepare('SELECT * FROM structured_assets WHERE asset_id=?').get(assetId)||null;
  }
  begin({assetId,mime,byteLength,width,height}){
    if(!validId(assetId)||!mimeTypes.has(mime)||!Number.isSafeInteger(byteLength)||byteLength<12||!supportedDimensions(width,height))fail('IMAGE_ASSET_MANIFEST_INVALID');
    return this.db.transaction(()=>{
      const prior=this.manifest(assetId);
      if(prior){
        if(prior.mime!==mime||prior.byte_length!==byteLength||prior.width!==width||prior.height!==height)fail('IMAGE_ASSET_MANIFEST_CONFLICT');
        return {ok:true,assetId,nextOffset:prior.received,ready:prior.ready===1};
      }
      this.db.prepare('INSERT INTO structured_assets(asset_id,mime,byte_length,width,height,created_at) VALUES(?,?,?,?,?,?)').run(assetId,mime,byteLength,width,height,new Date().toISOString());
      return {ok:true,assetId,nextOffset:0,ready:false};
    });
  }
  write({assetId,offset,base64}){
    if(!Number.isSafeInteger(offset)||offset<0||offset%maxChunkBytes!==0||typeof base64!=='string'||!base64||base64.length>Math.ceil(maxChunkBytes/3)*4)fail('IMAGE_ASSET_CHUNK_INVALID');
    const bytes=Buffer.from(base64,'base64');
    if(!bytes.length||bytes.length>maxChunkBytes||bytes.toString('base64')!==base64)fail('IMAGE_ASSET_CHUNK_INVALID');
    return this.db.transaction(()=>{
      const row=this.manifest(assetId);
      if(!row||offset+bytes.length>row.byte_length||bytes.length<maxChunkBytes&&offset+bytes.length!==row.byte_length)fail('IMAGE_ASSET_CHUNK_RANGE_INVALID');
      if(offset<row.received){
        const prior=this.db.prepare('SELECT contents FROM structured_asset_parts WHERE asset_id=? AND byte_offset=?').get(assetId,offset);
        if(!prior||!Buffer.from(prior.contents).equals(bytes))fail('IMAGE_ASSET_CHUNK_CONFLICT');
        return {ok:true,assetId,nextOffset:row.received,ready:row.ready===1,idempotentReplay:true};
      }
      if(row.ready||offset!==row.received)fail('IMAGE_ASSET_CHUNK_OUT_OF_ORDER');
      this.db.prepare('INSERT INTO structured_asset_parts VALUES(?,?,?)').run(assetId,offset,bytes);
      this.db.prepare('UPDATE structured_assets SET received=? WHERE asset_id=? AND ready=0').run(offset+bytes.length,assetId);
      return {ok:true,assetId,nextOffset:offset+bytes.length,ready:false};
    });
  }
  *bytes(assetId){
    const row=this.manifest(assetId);
    if(!row||row.received!==row.byte_length)fail('IMAGE_ASSET_INCOMPLETE');
    const statement=this.db.prepare('SELECT contents FROM structured_asset_parts WHERE asset_id=? AND byte_offset=?');
    for(let offset=0;offset<row.byte_length;offset+=maxChunkBytes){
      const part=statement.get(assetId,offset);
      if(!part||part.contents.byteLength!==Math.min(maxChunkBytes,row.byte_length-offset))fail('IMAGE_ASSET_CHUNK_CORRUPT');
      yield Buffer.from(part.contents);
    }
  }
  finalize({assetId}){
    const active=this.#finalizing.get(assetId);
    if(active)return active;
    const work=this.#validateAndFinalize(assetId).finally(()=>this.#finalizing.delete(assetId));
    this.#finalizing.set(assetId,work);
    return work;
  }
  async #validateAndFinalize(assetId){
      const row=this.manifest(assetId);
      if(!row||row.received!==row.byte_length)fail('IMAGE_ASSET_INCOMPLETE');
      if(row.ready)return {ok:true,assetId,ready:true,byteLength:row.byte_length};
      const hash=createHash('sha256'),headerParts=[];
      let initialSize=0,last=Buffer.alloc(0),header=null;
      for(const bytes of this.bytes(assetId)){
        hash.update(bytes);
        if(!header){
          // The longest JPEG application segments may precede the SOF marker.
          // The client can re-encode an undecodable header before retrying.
          if(initialSize<16*1024*1024){headerParts.push(bytes);initialSize+=bytes.length;header=imageHeader(Buffer.concat(headerParts,initialSize));}
        }
        last=bytes.length>=12?bytes.subarray(-12):Buffer.concat([last,bytes]).subarray(-12);
      }
      if('sha256:'+hash.digest('hex')!==assetId)fail('IMAGE_ASSET_DIGEST_MISMATCH');
      if(!header||header.mime!==row.mime||header.width!==row.width||header.height!==row.height||header.declaredBytes!==undefined&&header.declaredBytes!==row.byte_length||!hasTrailer(row.mime,last))fail('IMAGE_ASSET_FORMAT_INVALID');
      // Complete uploads are immutable. Decode outside the write transaction,
      // and publish readiness only after validation of the exact stored bytes.
      if(row.mime==='image/png')await validateStructuredPng(this.bytes(assetId),row.width,row.height);
      return this.db.transaction(()=>{
        const current=this.manifest(assetId);
        if(!current||current.received!==row.received||current.byte_length!==row.byte_length||
          current.mime!==row.mime||current.width!==row.width||current.height!==row.height)fail('IMAGE_ASSET_MANIFEST_CONFLICT');
        if(!current.ready)this.db.prepare('UPDATE structured_assets SET ready=1 WHERE asset_id=? AND ready=0').run(assetId);
        return {ok:true,assetId,ready:true,byteLength:row.byte_length};
      });
  }
}
