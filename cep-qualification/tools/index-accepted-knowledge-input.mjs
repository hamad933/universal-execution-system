import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,rename,rm} from 'node:fs/promises';
import {basename,join,posix,resolve} from 'node:path';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const [folder,id,...extra]=process.argv.slice(2);
if(!folder||!/^C\d{2}$/.test(id||'')||extra.length)throw Error('USAGE: node tools/index-accepted-knowledge-input.mjs INPUT_PACKET COLLECTION_ID');
const root=resolve(folder);
const read=path=>readFile(join(root,path));
const manifest=JSON.parse(await read('manifest.json'));
const index=JSON.parse(await read('reference_index.json'));
if(manifest.schema!=='cep.knowledge-input.packet.v1'||!Array.isArray(index.collection_aliases))throw Error('KNOWLEDGE_INPUT_PACKET_REQUIRED');
const earlier=manifest.collections.find(row=>row.collection_id===id);
const excluded=manifest.excluded.find(row=>row.collection_id===id);
const prior=earlier??excluded;
if(!prior||!prior.koc_path||!prior.logical_id||!prior.program)throw Error('OWNER_INPUT_IDENTITY_NOT_PRESENT:'+id);
const packetPath=prior.program+'/'+basename(prior.koc_path);
const raw=await read(packetPath),sha256=hash(raw);
if(earlier&&earlier.sha256!==sha256)throw Error('ALREADY_ACCEPTED_INPUT_DIGEST_CHANGED:'+id);
if(earlier&&manifest.reference_index?.sha256===hash(await read('reference_index.json'))){
  console.log(JSON.stringify({status:'UNCHANGED',id,packetPath,bytes:raw.length,sha256}));
  process.exit(0);
}
const source=new TextDecoder('utf-8',{fatal:true}).decode(raw);
const entry={...prior,status:'OWNER_ACCEPTED_INPUT',packet_path:packetPath,bytes:raw.length,sha256,source_modified_utc:null,
  custody:{kind:'OWNER_SUPPLIED_LOCAL_FILE',capture:'CEP-LOCAL-DEC13-REMAINDER__THREE_MODE_PARITY__SHARED_COMPLETION__KNOWLEDGE_IN_PLACE'}};
manifest.collections=[...manifest.collections.filter(row=>row.collection_id!==id),entry].sort((a,b)=>a.collection_id.localeCompare(b.collection_id));
manifest.excluded=manifest.excluded.filter(row=>row.collection_id!==id);
manifest.collection_counts={...Object.fromEntries([...new Set(manifest.collections.map(row=>row.program))].map(program=>[program,manifest.collections.filter(row=>row.program===program).length])),total:manifest.collections.length};
manifest.markdown_bytes=manifest.collections.reduce((sum,row)=>sum+row.bytes,0);
manifest.scope_authority='OWNER_RULE: 44 accepted Learning Markdown collections, including C05 under the December 13 Owner dispatch. Preserve source bytes and embedded HTML representation.';
index.collection_aliases=index.collection_aliases.map(row=>row.collection_id===id?{...row,packet_path:packetPath,status:entry.status}:row);

const indexedAliases=new Map(index.collection_aliases.map(row=>[row.collection_id,row]));
const driveTargets=new Map(index.collection_aliases.filter(row=>row.provider_file_id).map(row=>[row.provider_file_id,row]));
for(const row of index.drive_aliases){
  const target=index.collection_aliases.find(item=>item.koc_path===row.route?.koc_path);
  if(target)driveTargets.set(row.provider_id,target);
}
const localLinks=index.local_link_candidates.filter(item=>item.source!==id);
const driveLinks=index.drive_occurrences.filter(item=>item.source!==id);
const anchors=index.explicit_anchor_candidates.filter(item=>item.source!==id);
let fenced=null;
for(const [offset,line] of source.split(/\r?\n/).entries()){
  const marker=/^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
  if(marker){if(!fenced)fenced=marker;else if(marker[0]===fenced[0]&&marker.length>=fenced.length)fenced=null;continue;}
  if(fenced)continue;
  const number=offset+1;
  for(const match of line.matchAll(/<(?:[a-z][\w:-]*)\b[^>]*?\b(?:id|name)=["']([^"']+)["']/gi)){
    anchors.push({source:id,line:number,anchor:match[1]});
  }
  const links=[
    ...line.matchAll(/(?<!!)\[([^\]]*)\]\(<?([^\s)>]+)>?(?:\s+["'][^)]*["'])?\)/g),
    ...[...line.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>(.*?)<\/a>/gi)].map(match=>[match[0],match[2].replace(/<[^>]+>/g,''),match[1]])
  ];
  for(const [markup,label,href] of links){
    const url=new URL(href,'https://cep-input.invalid/'+packetPath);
    const providerId=['drive.google.com','docs.google.com'].includes(url.hostname)?
      /\/(?:d|folders)\/([\w-]+)/.exec(url.pathname)?.[1]||url.searchParams.get('id'):null;
    if(providerId)driveLinks.push({source:id,line:number,provider_id:providerId,original_url:href,label});
    if(url.hostname!=='cep-input.invalid')continue;
    const targetPath=url.pathname.slice(1),target=[...indexedAliases.values()].find(row=>row.packet_path===targetPath)||
      [...indexedAliases.values()].find(row=>row.program===prior.program&&posix.basename(row.koc_path??'')===posix.basename(targetPath));
    localLinks.push({source:id,line:number,original_href:href,syntax:markup.startsWith('<a')?'HTML_ANCHOR':'MARKDOWN_INLINE',label,
      fragment:url.hash.slice(1)||null,target_collection_candidate:target?.collection_id??null,target_packet_path:target?.packet_path??null,
      target_status:target?.status??'OUTSIDE_CORPUS_OR_UNRESOLVED'});
  }
}
index.local_link_candidates=localLinks.map(link=>link.target_collection_candidate===id?{...link,target_packet_path:packetPath,target_status:entry.status}:link);
index.explicit_anchor_candidates=anchors;
index.drive_occurrences=driveLinks;
const oldDrive=new Map(index.drive_aliases.map(row=>[row.provider_id,row]));
const grouped=new Map();
for(const row of driveLinks){
  if(!grouped.has(row.provider_id))grouped.set(row.provider_id,[]);
  grouped.get(row.provider_id).push(row);
}
index.drive_aliases=[...grouped].sort(([a],[b])=>a.localeCompare(b)).map(([provider_id,rows])=>{
  const old=oldDrive.get(provider_id),target=driveTargets.get(provider_id);
  return {...old,provider_id,occurrences:rows.length,source_labels:[...new Set(rows.map(row=>row.label))].slice(0,12),
    route:old?.route??(target?{koc_path:target.koc_path,logical_id:target.logical_id}:null),
    classification:target?.status??old?.classification??'OUTSIDE_ACCEPTED_MARKDOWN_CORPUS_PROVENANCE'};
});
const indexBytes=JSON.stringify(index,null,2)+'\n';
Object.assign(manifest.reference_index,{sha256:hash(indexBytes),drive_provider_ids:index.drive_aliases.length,drive_url_occurrences:driveLinks.length,
  mapped_provider_ids:index.drive_aliases.filter(row=>row.route).length,unmapped_provider_ids:index.drive_aliases.filter(row=>!row.route).length,
  local_link_candidates:localLinks.length,explicit_anchor_candidates:anchors.length});
const manifestBytes=JSON.stringify(manifest,null,2)+'\n';
const readme=(await read('README.txt')).toString('utf8').replace(
  /^Scope:.*$/m,'Scope: 28 accepted CEP Learning Markdown collections (C01–C28, including the Owner-supplied C05) and 16 accepted English Learning Markdown collections (M01–M16). Retain exact source bytes, filenames and accepted representation. HTML source packets, KOC plan/state/QA and unrelated files remain out of scope.'
).replace('missing external sources, QA, HTML or C05','missing external sources, QA or HTML');
const changed=new Map([['reference_index.json',indexBytes],['README.txt',readme],['manifest.json',manifestBytes]]);
const sums=new Map((await read('SHA256SUMS.txt')).toString('utf8').trim().split(/\r?\n/).map(line=>{
  const match=/^([a-f0-9]{64})\s+\*?(.+)$/.exec(line);
  if(!match)throw Error('KNOWLEDGE_INPUT_CHECKSUM_ROW_INVALID');
  return [match[2],match[1]];
}));
for(const [file,bytes] of changed)sums.set(file,hash(bytes));
sums.set(packetPath,sha256);
const sumBytes=[...sums].sort(([a],[b])=>a.localeCompare(b)).map(([file,digest])=>digest+'  '+file).join('\n')+'\n';
async function replace(path,bytes){
  const file=join(root,path),temp=file+'.'+randomUUID()+'.tmp';
  try{await writeFile(temp,bytes,{flag:'wx',flush:true});await rename(temp,file);}
  finally{await rm(temp,{force:true});}
}
await replace('reference_index.json',indexBytes);
await replace('README.txt',readme);
await replace('SHA256SUMS.txt',sumBytes);
await replace('manifest.json',manifestBytes);
console.log(JSON.stringify({status:'INDEXED',id,packetPath,bytes:raw.length,sha256,collections:manifest.collection_counts.total}));
