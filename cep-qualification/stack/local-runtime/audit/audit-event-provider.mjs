import {OperationalOwnerStore} from '../persistence/operational-owner-store.mjs';
import {withFileLock,durableAppend} from '../durable-file-operations.mjs';
import {existsSync,mkdirSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';

const canonical=value=>JSON.stringify(canonicalize(value));
function canonicalize(value){if(Array.isArray(value))return value.map(canonicalize);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonicalize(value[key])]));return value}
const sha256=value=>createHash('sha256').update(value).digest('hex');
const safeText=(value,max=4000)=>String(value??'').slice(0,max);
const isIso=value=>{
  if(typeof value!=='string')return false;
  const match=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if(!match||!Number.isFinite(Date.parse(value)))return false;
  const [,year,month,day,hour,minute,second]=match.map(Number);
  const calendar=new Date(Date.UTC(year,month-1,day,hour,minute,second));
  return calendar.getUTCFullYear()===year&&calendar.getUTCMonth()===month-1&&calendar.getUTCDate()===day&&
    calendar.getUTCHours()===hour&&calendar.getUTCMinutes()===minute&&calendar.getUTCSeconds()===second;
};
const validEvent=(event,sequence,previousHash,ids)=>{
  if(!event||typeof event!=='object'||event.schema!=='CEP_AUDIT_EVENT_V1'||event.sequence!==sequence||
     typeof event.eventId!=='string'||!event.eventId.trim()||ids.has(event.eventId)||
     !isIso(event.occurredAt)||event.previousHash!==previousHash||
     !['actor','action','target','outcome'].every(k=>typeof event[k]==='string'&&event[k].trim())||
     (event.correlationId!==null&&typeof event.correlationId!=='string')||
     !/^[a-f0-9]{64}$/.test(String(event.hash))||eventHash(event)!==event.hash)return false;
  ids.add(event.eventId);return true;
};
const chainCheck=events=>{let previousHash='GENESIS';const ids=new Set();for(let i=0;i<events.length;i++){
  if(!validEvent(events[i],i+1,previousHash,ids))return {valid:false,firstInvalidSequence:i+1};previousHash=events[i].hash;
}return {valid:true,firstInvalidSequence:null};};
const annotationCheck=(events,annotations)=>{const ids=new Set(events.map(e=>e.eventId)),pairs=new Set(),noteIds=new Set(),lastRevision=new Map();
 for(const a of annotations){const pair=`${a.eventId}\u0000${a.revision}`;
  if(a?.schema!=='CEP_AUDIT_ANNOTATION_V1'||!ids.has(a.eventId)||!Number.isSafeInteger(a.revision)||a.revision<1||
     typeof a.annotationId!=='string'||!a.annotationId.trim()||noteIds.has(a.annotationId)||pairs.has(pair)||!isIso(a.createdAt)||
     typeof a.actor!=='string'||!a.actor.trim()||typeof a.note!=='string'||!a.note.trim()||
     a.revision!==(lastRevision.get(a.eventId)||0)+1)return false;
  pairs.add(pair);noteIds.add(a.annotationId);lastRevision.set(a.eventId,a.revision);
 }return true;
};
const jsonDetails=value=>{if(value==null)return null;try{
 const seen=new WeakSet();const check=(v,depth=0)=>{
  if(depth>64)throw Error('DEPTH');
  if(v===null||typeof v==='string'||typeof v==='boolean')return;
  if(typeof v==='number'&&Number.isFinite(v))return;
  if(typeof v!=='object'||seen.has(v))throw Error('LOSSY');
  seen.add(v);
  if(!Array.isArray(v)&&Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)throw Error('NON_JSON');
  for(const key of Object.keys(v))check(v[key],depth+1);
  seen.delete(v);
 };check(value);if(typeof value!=='object'||Array.isArray(value))throw Error('ROOT_NOT_OBJECT');
 const decoded=JSON.parse(JSON.stringify(value));if(canonical(decoded)!==canonical(value))throw Error('LOSSY');return decoded;
 }catch{throw Object.assign(Error('AUDIT_DETAILS_INVALID'),{code:'AUDIT_DETAILS_INVALID'});}};

const eventPayload=event=>({schema:event.schema,sequence:event.sequence,eventId:event.eventId,occurredAt:event.occurredAt,actor:event.actor,action:event.action,target:event.target,outcome:event.outcome,correlationId:event.correlationId,details:event.details,previousHash:event.previousHash});
const eventHash=event=>sha256(canonical(eventPayload(event)));

function readJsonl(path){
  if(!existsSync(path))return [];
  const text=readFileSync(path,'utf8');if(!text.trim())return [];
  return text.split(/\r?\n/).filter(Boolean).map((line,index)=>{try{return JSON.parse(line)}catch{throw Object.assign(Error('AUDIT_STORAGE_CORRUPT'),{code:'AUDIT_STORAGE_CORRUPT',line:index+1})}});
}

export class AuditEventProvider{
  constructor({root,clock=()=>new Date(),persistenceProvider=null}={}){
    if(!root)throw Error('AUDIT_ROOT_REQUIRED');
    this.owner='AuditEventProvider';this.version='1.0.0';this.root=resolve(root);this.clock=clock;this.operationalStore=persistenceProvider?new OperationalOwnerStore(persistenceProvider):null;
    mkdirSync(this.root,{recursive:true});this.eventsPath=join(this.root,'audit-events.jsonl');this.annotationsPath=join(this.root,'audit-annotations.jsonl');
    if(this.operationalStore){if(!this.operationalStore.connection.prepare("SELECT owner FROM operational_imports WHERE owner='audit'").get()){const events=readJsonl(this.eventsPath),annotations=readJsonl(this.annotationsPath);if(!chainCheck(events).valid||!annotationCheck(events,annotations))throw Error('AUDIT_CHAIN_INVALID');this.operationalStore.importAudit(events,annotations);}const snapshot=this.operationalStore.auditSnapshot();this.events=snapshot.events;this.annotations=snapshot.annotations;}else{this.events=readJsonl(this.eventsPath);this.annotations=readJsonl(this.annotationsPath);}
  }
  descriptor(){return {owner:this.owner,version:this.version,availability:'AVAILABLE',domainKind:'CEP_AUDIT_EVENT',storage:this.operationalStore?'SQLITE_OPERATIONAL_OWNER':'DURABLE_JSONL_COMPATIBILITY',appendOnlyApplicationContract:true,databaseImmutabilityProven:false,encryption:false,eventSchema:'CEP_AUDIT_EVENT_V1',annotationSchema:'CEP_AUDIT_ANNOTATION_V1',hashChain:{algorithm:'SHA-256',scope:'CANONICAL_AUDIT_EVENT_RECORD'},annotationsStoredSeparately:true,semanticCommandReceiptsAreAuditEvents:false};}
  #refresh(){if(this.operationalStore){if(!this.operationalStore.connection.prepare("SELECT owner FROM operational_imports WHERE owner='audit'").get()){const events=readJsonl(this.eventsPath),annotations=readJsonl(this.annotationsPath);if(!chainCheck(events).valid||!annotationCheck(events,annotations))throw Error('AUDIT_CHAIN_INVALID');this.operationalStore.importAudit(events,annotations);}const snapshot=this.operationalStore.auditSnapshot();this.events=snapshot.events;this.annotations=snapshot.annotations;}else{this.events=readJsonl(this.eventsPath);this.annotations=readJsonl(this.annotationsPath);}}
  verify(){
    this.#refresh();
    const chain=chainCheck(this.events);
    return {ok:true,valid:chain.valid&&annotationCheck(this.events,this.annotations),
      firstInvalidSequence:chain.firstInvalidSequence,observedScope:this.#scope()};
  }
  #scope(){const count=this.events.length,last=this.events[count-1]||null;return {fromSequence:count?1:null,toSequence:count?Number(last.sequence):null,count,watermarkHash:last?.hash||'GENESIS'};}
  append({eventId,occurredAt,actor,action,target,outcome,correlationId=null,details=null}={}){
    return withFileLock(this.eventsPath,()=>{const verify=this.verify();if(!verify.valid)return {ok:false,code:'AUDIT_CHAIN_INVALID',firstInvalidSequence:verify.firstInvalidSequence,observedScope:verify.observedScope};
    const required={actor:safeText(actor,240),action:safeText(action,240),target:safeText(target,400),outcome:safeText(outcome,120)};
    if(![actor,action,target,outcome].every(value=>typeof value==='string'&&value.trim().length>0))return {ok:false,code:'AUDIT_EVENT_FIELDS_REQUIRED'};
    if(occurredAt!=null&&!isIso(occurredAt))return {ok:false,code:'AUDIT_TIMESTAMP_INVALID'};
    if(eventId!=null&&(typeof eventId!=='string'||!eventId.trim()||eventId.length>240))return {ok:false,code:'AUDIT_EVENT_ID_INVALID'};
    if(correlationId!=null&&(typeof correlationId!=='string'||correlationId.length>240))return {ok:false,code:'AUDIT_CORRELATION_ID_INVALID'};
    let normalizedDetails;try{normalizedDetails=jsonDetails(details);}catch{return {ok:false,code:'AUDIT_DETAILS_INVALID'};}
    const prior=this.events.at(-1),event={schema:'CEP_AUDIT_EVENT_V1',sequence:this.events.length+1,eventId:eventId||`audit-${randomUUID()}`,occurredAt:occurredAt?new Date(occurredAt).toISOString():this.clock().toISOString(),...required,correlationId:correlationId==null?null:safeText(correlationId,240),details:normalizedDetails,previousHash:prior?.hash||'GENESIS'};
    const existing=this.events.find(item=>item.eventId===event.eventId);if(existing){const intent=x=>canonical({actor:x.actor,action:x.action,target:x.target,outcome:x.outcome,correlationId:x.correlationId,details:x.details,...(occurredAt?{occurredAt:x.occurredAt}:{})});return intent(existing)===intent(event)?{ok:true,idempotentReplay:true,event:structuredClone(existing),observedScope:this.#scope()}:{ok:false,code:'AUDIT_EVENT_ID_CONFLICT',eventId:event.eventId};}
    event.hash=eventHash(event);if(this.operationalStore)this.operationalStore.appendAudit(event);else durableAppend(this.eventsPath,JSON.stringify(event)+'\n');this.events.push(event);return {ok:true,event:structuredClone(event),observedScope:this.#scope()};});
  }
  search({actor,action,target,outcome,correlationId,from,to,limit=50,cursor=null}={}){
    const integrity=this.verify();if(!integrity.valid)return {ok:false,code:'AUDIT_CHAIN_INVALID',firstInvalidSequence:integrity.firstInvalidSequence,observedScope:integrity.observedScope};
    const before=this.#scope(),max=Number(limit),filters={actor:actor||null,action:action||null,target:target||null,outcome:outcome||null,correlationId:correlationId||null,from:from||null,to:to||null};
    const isoValid=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(x)&&Number.isFinite(Date.parse(x));
    if((from&&!isoValid(from))||(to&&!isoValid(to))||(from&&to&&Date.parse(from)>Date.parse(to)))return {ok:false,code:'INVALID_DATE_FILTER'};
    if(!Number.isSafeInteger(max)||max<1||max>200)return {ok:false,code:'INVALID_LIMIT'};
    const queryHash=sha256(canonical(filters));let afterSequence=0,watermark=this.events.length,watermarkHash=before.watermarkHash;
    if(cursor!=null){try{const c=JSON.parse(Buffer.from(String(cursor),'base64url').toString('utf8'));if(c.queryHash!==queryHash||!Number.isSafeInteger(c.afterSequence)||c.afterSequence<0||!Number.isSafeInteger(c.watermark)||c.watermark<c.afterSequence||c.watermark>this.events.length||(c.watermark?this.events[c.watermark-1]?.hash:'GENESIS')!==c.watermarkHash)throw Error('INVALID_CURSOR');afterSequence=c.afterSequence;watermark=c.watermark;watermarkHash=c.watermarkHash;}catch{return {ok:false,code:'INVALID_CURSOR'}}}
    const matches=this.events.filter(event=>{const at=Date.parse(event.occurredAt);return event.sequence>afterSequence&&event.sequence<=watermark&&(!actor||event.actor===actor)&&(!action||event.action===action)&&(!target||event.target===target)&&(!outcome||event.outcome===outcome)&&(!correlationId||event.correlationId===correlationId)&&(!from||at>=Date.parse(from))&&(!to||at<=Date.parse(to));});
    const page=matches.slice(0,max),nextCursor=matches.length>max?Buffer.from(canonical({afterSequence:page.at(-1).sequence,watermark,watermarkHash,queryHash})).toString('base64url'):null;
    return {ok:true,events:structuredClone(page),pagination:{limit:max,cursor,nextCursor,returned:page.length},filters,observedScope:{...before,fromSequence:watermark?1:null,toSequence:watermark||null,count:watermark,watermarkHash},
      provider:{owner:this.owner,storage:this.operationalStore?'SQLITE_OPERATIONAL_OWNER':'DURABLE_JSONL_COMPATIBILITY'},historyMutated:false};
  }
  annotate({eventId,actor,note,expectedRevision=null}={}){
    return withFileLock(this.eventsPath,()=>{this.#refresh();const verify=this.verify();if(!verify.valid)return {ok:false,code:'AUDIT_CHAIN_INVALID'};
    if(expectedRevision!==null&&(!Number.isSafeInteger(expectedRevision)||expectedRevision<0))return {ok:false,code:'AUDIT_EXPECTED_REVISION_INVALID'};const event=this.events.find(item=>item.eventId===String(eventId||''));if(!event)return {ok:false,code:'AUDIT_EVENT_NOT_FOUND'};
    const text=safeText(note,4000),who=safeText(actor,240);if(!text||!who)return {ok:false,code:'AUDIT_ANNOTATION_FIELDS_REQUIRED'};
    const revisions=this.annotations.filter(item=>item.eventId===event.eventId).map(x=>x.revision);if(new Set(revisions).size!==revisions.length)return {ok:false,code:'AUDIT_ANNOTATION_REVISION_CONFLICT'};const last=Math.max(0,...revisions);if(expectedRevision!==null&&expectedRevision!==last)return {ok:false,code:'AUDIT_ANNOTATION_REVISION_CONFLICT',currentRevision:last,expectedRevision,eventId:event.eventId};
    const eventHashBefore=event.hash,eventCountBefore=this.events.length,annotation={schema:'CEP_AUDIT_ANNOTATION_V1',annotationId:`annotation-${randomUUID()}`,eventId:event.eventId,revision:last+1,actor:who,note:text,createdAt:this.clock().toISOString()};
    if(this.operationalStore)this.operationalStore.appendAnnotation(annotation);else durableAppend(this.annotationsPath,JSON.stringify(annotation)+'\n');this.annotations.push(annotation);
    return {ok:true,annotation:structuredClone(annotation),eventHashBefore,eventHashAfter:event.hash,eventCountBefore,eventCountAfter:this.events.length,eventMutated:event.hash!==eventHashBefore||this.events.length!==eventCountBefore};});
  }
  listAnnotations(eventId){this.#refresh();return structuredClone(this.annotations.filter(item=>item.eventId===String(eventId||'')));}
  searchAnnotations({limit=200,cursor=null}={}){
    const verified=this.verify();if(!verified.valid)return {ok:false,code:'AUDIT_CHAIN_INVALID'};
    const max=Number(limit);if(!Number.isSafeInteger(max)||max<1||max>200)return {ok:false,code:'INVALID_LIMIT'};
    const ordered=[...this.annotations].sort((a,b)=>a.eventId.localeCompare(b.eventId)||a.revision-b.revision||a.annotationId.localeCompare(b.annotationId));
    let offset=0,watermark=ordered.length,digest=sha256(canonical(ordered));
    if(cursor!=null){try{
      const c=JSON.parse(Buffer.from(String(cursor),'base64url').toString('utf8'));
      if(!Number.isSafeInteger(c.offset)||c.offset<0||!Number.isSafeInteger(c.watermark)||c.watermark<c.offset||c.watermark>ordered.length||
         c.digest!==sha256(canonical(ordered.slice(0,c.watermark))))throw Error('BAD_CURSOR');
      offset=c.offset;watermark=c.watermark;digest=c.digest;
    }catch{return {ok:false,code:'INVALID_CURSOR'};}}
    const page=ordered.slice(offset,Math.min(offset+max,watermark));
    const nextCursor=offset+page.length<watermark?Buffer.from(canonical({offset:offset+page.length,watermark,digest})).toString('base64url'):null;
    return {ok:true,annotations:structuredClone(page),pagination:{limit:max,cursor,nextCursor,returned:page.length},observedScope:{count:watermark,watermarkHash:digest}};
  }
}
