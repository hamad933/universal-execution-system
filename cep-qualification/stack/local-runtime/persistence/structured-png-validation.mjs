import {Writable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {crc32,createInflate} from 'node:zlib';

const signature=Buffer.from([137,80,78,71,13,10,26,10]);
const colorDepths={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]};
const channelCount={0:1,2:3,3:1,4:2,6:4};
const adam7=[[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]];
const invalid=()=>Object.assign(Error('IMAGE_ASSET_FORMAT_INVALID'),{status:422,code:'IMAGE_ASSET_FORMAT_INVALID'});

class PngFrames {
  constructor(width,height){
    this.width=width;
    this.height=height;
    this.state='signature';
    this.field=Buffer.alloc(13);
    this.fieldLength=0;
    this.image=null;
    this.paletteSize=0;
    this.dataBytes=0;
    this.seenData=false;
    this.closedData=false;
  }
  beginChunk(field){
    const length=field.readUInt32BE(0),type=field.toString('latin1',4,8);
    if(length>0x7fffffff||!/^[A-Za-z]{4}$/.test(type)||type[2]!==type[2].toUpperCase())throw invalid();
    if(this.image===null&&(type!=='IHDR'||length!==13)||type==='IHDR'&&this.image!==null)throw invalid();
    if(this.seenData&&type!=='IDAT')this.closedData=true;
    if(type==='PLTE'){
      if(this.paletteSize||this.seenData||!length||length%3||length>768||[0,4].includes(this.image.color)||this.image.color===3&&length/3>2**this.image.depth)throw invalid();
      this.paletteSize=length/3;
    }
    if(type==='IDAT'){
      if(this.closedData||this.image.color===3&&!this.paletteSize)throw invalid();
      this.seenData=true;
      this.dataBytes+=length;
    }
    if(type==='IEND'&&(length!==0||!this.dataBytes))throw invalid();
    if(type[0]===type[0].toUpperCase()&&!['IHDR','PLTE','IDAT','IEND'].includes(type))throw invalid();
    this.type=type;
    this.remaining=length;
    this.crc=crc32(field.subarray(4));
    this.state=length?'payload':'crc';
    this.headerLength=0;
  }
  *compressed(parts){
    const header=Buffer.alloc(13);
    for(const bytes of parts){
      let offset=0;
      while(offset<bytes.length){
        if(this.state==='done')throw invalid();
        if(this.state==='payload'){
          const count=Math.min(this.remaining,bytes.length-offset),part=bytes.subarray(offset,offset+count);
          this.crc=crc32(part,this.crc);
          offset+=count;
          this.remaining-=count;
          if(!this.remaining)this.state='crc';
          if(this.type==='IHDR'){
            part.copy(header,this.headerLength);
            this.headerLength+=part.length;
          }else if(this.type==='IDAT')yield part;
          continue;
        }
        const needed=this.state==='crc'?4:8,count=Math.min(needed-this.fieldLength,bytes.length-offset);
        bytes.copy(this.field,this.fieldLength,offset,offset+count);
        this.fieldLength+=count;
        offset+=count;
        if(this.fieldLength!==needed)continue;
        this.fieldLength=0;
        const field=this.field.subarray(0,needed);
        if(this.state==='signature'){
          if(!field.equals(signature))throw invalid();
          this.state='chunk';
        }else if(this.state==='chunk')this.beginChunk(field);
        else{
          if(field.readUInt32BE(0)!==this.crc)throw invalid();
          if(this.type==='IHDR'){
            const depth=header[8],color=header[9],interlace=header[12];
            if(header.readUInt32BE(0)!==this.width||header.readUInt32BE(4)!==this.height||!colorDepths[color]?.includes(depth)||header[10]!==0||header[11]!==0||interlace>1)throw invalid();
            this.image={depth,color,interlace};
          }
          this.state=this.type==='IEND'?'done':'chunk';
        }
      }
    }
    if(this.state!=='done')throw invalid();
  }
}

function paeth(left,up,diagonal){
  const p=left+up-diagonal,a=Math.abs(p-left),b=Math.abs(p-up),c=Math.abs(p-diagonal);
  return a<=b&&a<=c?left:b<=c?up:diagonal;
}

// Validate the decompressed scanlines as they arrive. Only indexed images need
// unfiltering: their samples must also address an entry in the supplied palette.
class PngRows extends Writable {
  constructor(frames){
    super();
    this.frames=frames;
    this.passes=null;
    this.passIndex=0;
    this.offset=0;
    this.rows=0;
  }
  startPass(){
    const pass=this.passes[this.passIndex];
    this.rows=pass?.height??0;
    if(pass&&this.frames.image.color===3){
      this.previous=Buffer.alloc(pass.bytes);
      this.current=Buffer.alloc(pass.bytes);
    }
  }
  consume(chunk){
    if(!this.passes){
      const {width,height,image:{depth,color,interlace}}=this.frames;
      this.passes=(interlace?adam7:[[0,0,1,1]]).map(([x,y,dx,dy])=>{
        const columns=Math.ceil((width-x)/dx),rows=Math.ceil((height-y)/dy);
        return {width:columns,height:rows,bytes:Math.ceil(columns*channelCount[color]*depth/8)};
      }).filter(pass=>pass.width>0&&pass.height>0);
      this.startPass();
    }
    for(let cursor=0;cursor<chunk.length;){
      const pass=this.passes[this.passIndex];
      if(!pass)throw invalid();
      if(this.offset===0){
        this.filter=chunk[cursor++];
        if(this.filter>4)throw invalid();
        this.offset=1;
      }
      const count=Math.min(pass.bytes+1-this.offset,chunk.length-cursor);
      if(this.frames.image.color===3)chunk.copy(this.current,this.offset-1,cursor,cursor+count);
      this.offset+=count;
      cursor+=count;
      if(this.offset!==pass.bytes+1)continue;
      if(this.frames.image.color===3)this.checkPalette(pass);
      this.offset=0;
      if(--this.rows===0){this.passIndex++;this.startPass();}
    }
  }
  checkPalette(pass){
    const depth=this.frames.image.depth,mask=(1<<depth)-1;
    for(let i=0;i<pass.bytes;i++){
      const left=i?this.current[i-1]:0,up=this.previous[i],diagonal=i?this.previous[i-1]:0;
      const predictor=[0,left,up,(left+up)>>>1][this.filter]??paeth(left,up,diagonal);
      this.current[i]=(this.current[i]+predictor)&255;
      const samples=Math.min(8/depth,pass.width-i*(8/depth));
      for(let j=0;j<samples;j++)if(((this.current[i]>>>(8-(j+1)*depth))&mask)>=this.frames.paletteSize)throw invalid();
    }
    [this.previous,this.current]=[this.current,this.previous];
  }
  _write(chunk,encoding,callback){
    try{this.consume(chunk);callback();}catch(error){callback(error);}
  }
  _final(callback){
    callback(this.passes&&this.passIndex===this.passes.length&&this.offset===0?null:invalid());
  }
}

export async function validateStructuredPng(parts,width,height){
  const frames=new PngFrames(width,height),inflate=createInflate();
  try{
    await pipeline(frames.compressed(parts),inflate,new PngRows(frames));
    if(inflate.bytesWritten!==frames.dataBytes)throw invalid();
  }catch(error){
    if(error.code==='IMAGE_ASSET_CHUNK_CORRUPT')throw error;
    throw invalid();
  }
}
