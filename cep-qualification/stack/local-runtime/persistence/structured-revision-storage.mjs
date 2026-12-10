import {createHash} from 'node:crypto';
import {deflateRawSync,inflateRawSync} from 'node:zlib';

export const chunkedRevisionFormat='cep.structured-blocks.chunks.v1';
export const inlineRevisionFormat='cep.structured-blocks.v1';
export const verifiedChunkedPayload=Symbol('verifiedChunkedPayload');
const inlinePrefix='cep.structured-payload.deflate.v1:';
const inlineThreshold=1024*1024;
const minChunk=32*1024,maxChunk=512*1024,boundaryMask=(128*1024)-1;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const corruption=()=>Object.assign(Error('CONTENT_DIGEST_MISMATCH'),{code:'CONTENT_DIGEST_MISMATCH'});
const gear=Uint32Array.from({length:256},(_,i)=>{
  let value=Math.imul(i+1,0x9e3779b1);
  value=Math.imul(value^(value>>>16),0x85ebca6b);
  return value^(value>>>13);
});

function nextChunkEnd(bytes,start){
  let fingerprint=0;
  // The 32-bit recurrence forgets all earlier bytes after 32 iterations.
  // Boundaries before minChunk are ineligible.
  for(let offset=start+minChunk-32;offset<bytes.length;offset++){
    fingerprint=(fingerprint<<1)+gear[bytes[offset]]|0;
    const length=offset+1-start;
    if(length>=minChunk&&(length>=maxChunk||(fingerprint&boundaryMask)===0))return offset+1;
  }
  return bytes.length;
}

function decodeChunk(row,expected=null){
  try{
    if(!row||!Number.isInteger(row.raw_length)||row.raw_length<1||row.raw_length>maxChunk||!['raw','deflate'].includes(row.encoding))throw corruption();
    const payload=row.encoding==='deflate'?inflateRawSync(row.payload,{maxOutputLength:row.raw_length}):row.payload;
    if(payload.byteLength!==row.raw_length||(expected===null?hash(payload)!==row.chunk_sha256:!expected.equals(payload)))throw corruption();
    return payload;
  }catch{throw corruption();}
}

function encodeChunk(raw){
  const compressed=deflateRawSync(raw,{level:1});
  return compressed.length<raw.length?{encoding:'deflate',payload:compressed}:{encoding:'raw',payload:raw};
}

export function planRevisionStorage(payload,{captured=null,readableChunks=null,lazyEncoding=false}={}){
  // The worker can supply its already encoded, owned canonical bytes.
  // String callers keep the original exact storage-planning contract.
  const supplied=Buffer.isBuffer(payload),length=supplied?payload.length:Buffer.byteLength(payload);
  if(length<inlineThreshold)return null;
  const bytes=supplied?payload:Buffer.allocUnsafeSlow(length);
  if(!supplied)bytes.write(payload,'utf8');
  const storedByDigest=new Map(captured?.parts?.map(part=>[part.chunk_sha256,part]));
  const encodings=new Map(),parts=[];
  let start=0;
  while(start<length){
    // A previously verified whole chunk at this boundary has the same
    // fingerprint evolution when its exact bytes match. The previous final
    // chunk may end at EOF instead of an eligible boundary.
    const prior=captured?.parts?.[parts.length];
    const priorEnd=start+(prior?.raw_length??0);
    const comparable=prior&&prior.raw_length>0&&priorEnd<=length&&(parts.length<captured.parts.length-1||priorEnd===length);
    const verified=comparable?readableChunks?.get(prior.chunk_sha256):null;
    const reuse=!!verified&&bytes.subarray(start,priorEnd).equals(verified);
    const end=reuse?priorEnd:nextChunkEnd(bytes,start),raw=bytes.subarray(start,end);
    const digest=reuse?prior.chunk_sha256:hash(raw);
    let encoded=encodings.get(digest);
    if(!encoded&&!lazyEncoding){
      const stored=storedByDigest.get(digest);
      if(stored){
        const verified=readableChunks?.get(digest)??decodeChunk(stored,raw);
        if(!raw.equals(verified))throw corruption();
        encoded={encoding:stored.encoding,payload:stored.payload};
      }else{
        encoded=encodeChunk(raw);
        // Raw bytes already travel in the one contiguous source buffer.
        if(encoded.encoding==='raw')encoded.payload=null;
      }
      encodings.set(digest,encoded);
    }
    parts.push({start,length:raw.length,digest,encoded});
    start+=raw.length;
  }
  return {bytes,parts};
}

export function expandCapturedRevision({row,manifest,parts},{metadataOnly=false,readableChunks=null}={}){
  if(row?.format_version!==chunkedRevisionFormat)return row;
  const buffers=metadataOnly?null:[],digest=createHash('sha256');
  let length=0;
  const seen=new Set(),repeated=new Set(),verified=new Map();let cacheBytes=0;
  for(const part of parts){if(seen.has(part.chunk_sha256))repeated.add(part.chunk_sha256);else seen.add(part.chunk_sha256);}
  const view=payload=>Buffer.from(payload.buffer,payload.byteOffset,payload.byteLength);
  parts.forEach((part,index)=>{
    if(part.ordinal!==index)throw corruption();
    const prior=verified.get(part.chunk_sha256);
    const sameEncoded=prior&&part.raw_length===prior.row.raw_length&&part.encoding===prior.row.encoding&&ArrayBuffer.isView(part.payload)&&view(part.payload).equals(view(prior.row.payload));
    const bytes=sameEncoded?prior.bytes:decodeChunk(part);
    if(!prior&&repeated.has(part.chunk_sha256)&&cacheBytes+bytes.byteLength<=8*1024*1024){verified.set(part.chunk_sha256,{row:part,bytes});cacheBytes+=bytes.byteLength;}
    length+=bytes.byteLength;
    digest.update(bytes);
    readableChunks?.set(part.chunk_sha256,bytes);
    buffers?.push(bytes);
  });
  if(length!==manifest.byte_length||digest.digest('hex')!==row.content_sha256)throw corruption();
  return Object.defineProperty({...row,...(buffers?{content_json:Buffer.concat(buffers,length).toString('utf8')}:{})},verifiedChunkedPayload,{value:true});
}

// A small exact encoded-byte witness can confirm that only unrelated storage
// changed during off-thread readback. This work budget is NOT a document cap:
// larger captures retain bounded asynchronous revalidation instead.
export function canCompareCapturedSaveWitness(capture){
  const row=capture?.row;
  if(!row||typeof row.content_json!=='string'||typeof row.result_json!=='string')return false;
  const limit=8*1024*1024;
  let size=3*(row.content_json.length+row.result_json.length);
  if(size>limit)return false;
  if(row.format_version!==chunkedRevisionFormat)return true;
  if(!capture.manifest||!Array.isArray(capture.parts)||capture.parts.length>4096)return false;
  for(const part of capture.parts){
    if(!ArrayBuffer.isView(part.payload))return false;
    size+=part.payload.byteLength;
    if(size>limit)return false;
  }
  return true;
}

export function sameCapturedSaveWitness(a,b){
  if(!canCompareCapturedSaveWitness(a)||!canCompareCapturedSaveWitness(b))return false;
  for(const key of ['document_id','revision_id','content_json','content_sha256','format_version','result_json'])if(a.row[key]!==b.row[key])return false;
  if(a.row.format_version!==chunkedRevisionFormat)return true;
  if(a.manifest.byte_length!==b.manifest.byte_length||a.parts.length!==b.parts.length)return false;
  const view=value=>Buffer.from(value.buffer,value.byteOffset,value.byteLength);
  for(let i=0;i<a.parts.length;i++){
    const left=a.parts[i],right=b.parts[i];
    for(const key of ['ordinal','chunk_sha256','raw_length','encoding'])if(left[key]!==right[key])return false;
    if(!view(left.payload).equals(view(right.payload)))return false;
  }
  return true;
}

export class StructuredRevisionStorage{
  constructor(db){
    this.db=db;
    this.manifest=db.prepare('SELECT byte_length FROM structured_revision_manifests WHERE document_id=? AND revision_id=?');
    this.parts=db.prepare(`SELECT p.ordinal,p.chunk_sha256,c.raw_length,c.encoding,c.payload FROM structured_revision_parts p
      JOIN structured_revision_chunks c USING(chunk_sha256) WHERE p.document_id=? AND p.revision_id=? ORDER BY p.ordinal`);
    this.insertManifest=db.prepare('INSERT INTO structured_revision_manifests VALUES(?,?,?)');
    this.insertPart=db.prepare('INSERT INTO structured_revision_parts VALUES(?,?,?,?)');
    this.insertChunk=db.prepare('INSERT INTO structured_revision_chunks VALUES(?,?,?,?) ON CONFLICT(chunk_sha256) DO NOTHING');
    this.chunk=db.prepare('SELECT * FROM structured_revision_chunks WHERE chunk_sha256=?');
  }
  prepare(payload){
    return planRevisionStorage(payload,{lazyEncoding:true});
  }
  write(documentId,revisionId,{bytes,parts}){
    if(!this.db.transactionDepth)throw Error('STRUCTURED_REVISION_STORAGE_TRANSACTION_REQUIRED');
    const source=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    this.insertManifest.run(documentId,revisionId,source.length);
    let ordinal=0,insertedChunks=0,storedBytes=0;
    for(const {start,length,digest,encoded} of parts){
      const raw=source.subarray(start,start+length);
      const stored=this.chunk.get(digest);
      if(stored){
        const encodedBytes=encoded?.payload??raw;
        // These bytes were already checked against the bytes for this digest.
        // Alternate encodings still have to decode to the exact raw chunk.
        if(stored.raw_length!==length||stored.encoding!==encoded?.encoding||
          !Buffer.from(encodedBytes.buffer,encodedBytes.byteOffset,encodedBytes.byteLength).equals(stored.payload))decodeChunk(stored,raw);
      }else{
        const prepared=encoded??encodeChunk(raw),payload=prepared.payload??raw;
        this.insertChunk.run(digest,length,prepared.encoding,payload);
        insertedChunks++;storedBytes+=payload.length;
      }
      this.insertPart.run(documentId,revisionId,ordinal++,digest);
    }
    return {logicalBytes:source.length,storedBytes,insertedChunks,reusedChunks:ordinal-insertedChunks};
  }
  capture(row){
    if(row?.format_version!==chunkedRevisionFormat)return {row};
    if(row.content_json!=='{}')throw corruption();
    const keys=[row.document_id,row.revision_id],manifest=this.manifest.get(...keys);
    if(!manifest)throw corruption();
    return {row,manifest,parts:this.parts.all(...keys)};
  }
  expand(row,options){
    return expandCapturedRevision(this.capture(row),options);
  }
}

// Recovery retains its own complete bytes, including when the revision row,
// its manifest, or any revision chunk is lost. Avoid expanding old inline rows.
export function encodeIndependentPayload(payload){
  if(Buffer.byteLength(payload)<inlineThreshold)return payload;
  const bytes=Buffer.from(payload);
  const compressed=deflateRawSync(bytes,{level:1});
  const encoded=inlinePrefix+bytes.length+':'+compressed.toString('base64');
  return Buffer.byteLength(encoded)<bytes.length?encoded:payload;
}

export function expandIndependentPayload(row){
  if(!row?.content_json?.startsWith(inlinePrefix))return row;
  const content_json=decodeIndependentPayload(row.content_json,row.content_sha256);
  return Object.defineProperty({...row,content_json},verifiedChunkedPayload,{value:true});
}

export function decodeIndependentPayload(stored,expectedDigest){
  if(!stored.startsWith(inlinePrefix))return stored;
  const end=stored.indexOf(':',inlinePrefix.length);
  const length=Number(stored.slice(inlinePrefix.length,end));
  if(end<0||!Number.isSafeInteger(length)||length<inlineThreshold)throw corruption();
  try{
    const bytes=inflateRawSync(Buffer.from(stored.slice(end+1),'base64'),{maxOutputLength:length});
    if(bytes.length!==length||expectedDigest!==undefined&&hash(bytes)!==expectedDigest)throw corruption();
    return bytes.toString('utf8');
  }catch{throw corruption();}
}
