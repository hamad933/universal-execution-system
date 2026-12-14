import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir,stat} from 'node:fs/promises';
import {basename,extname,posix,resolve,relative,isAbsolute} from 'node:path';
import {parseArgs} from 'node:util';
import {Marked} from 'marked';
import {createStructuredMarkdownParser} from '../dist/foundation/structured/markdown-content.js';
import {chromium} from 'playwright';
import katex from '../support/vendor/katex/katex.min.cjs';
import {reseedStructuredBlocks} from '../dist/foundation/structured/table.js';
import {nativeKnowledgeContentDigest} from '../stack/local-runtime/persistence/native-knowledge-admission.mjs';
import {loadNativeCollection,publishPackage,validatePackage,withPackageUpdate} from './native-knowledge-package.mjs';
import {buildNativeKnowledgeDomains} from './prepare-native-knowledge-domains.mjs';
import {preparePortableKnowledge,portableInputSchema} from './prepare-portable-knowledge.mjs';
import {kocReaderPolicy,projectKocReaderContent} from './koc-reader-projection.mjs';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=(path)=>readFile(path,'utf8').then(JSON.parse);
const storageHost=host=>['drive.google.com','docs.google.com','drive.usercontent.google.com','drive.googleusercontent.com'].includes(host);
const storagePattern=/https?:\/\/(?:drive\.google\.com|docs\.google\.com|drive\.usercontent\.google\.com|drive\.googleusercontent\.com)[^\s<>"']*/gi;
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const identifier=/^[CM]\d{2}$/;
const prepareSchema='cep.knowledge.native.v2';
const browserAssetRoot=resolve(import.meta.dirname,'../dist');
const safePath=(root,path)=>{
  const destination=resolve(root,path),rel=relative(root,destination);
  if(!rel||isAbsolute(rel)||rel==='..'||rel.startsWith('..\\')||rel.startsWith('../'))throw Error('PATH_OUTSIDE_PACKET');
  return destination;
};

async function startParserServer(){
  const server=createServer(async(req,res)=>{
    const path=new URL(req.url,'http://127.0.0.1').pathname;
    if(path==='/'){res.writeHead(200,{'content-type':'text/html','content-security-policy':"default-src 'none'; script-src 'self'"});res.end('<!doctype html><meta charset=utf-8>');return;}
    try{
      if(!['.js','.mjs'].includes(extname(path)))throw Error('UNSUPPORTED_ASSET');
      const file=safePath(browserAssetRoot,decodeURIComponent(path.slice(1)));
      const bytes=await readFile(file);
      res.writeHead(200,{'content-type':'text/javascript; charset=utf-8'});res.end(bytes);
    }catch{res.writeHead(404);res.end();}
  });
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  return {server,base:'http://127.0.0.1:'+server.address().port};
}

async function convertInChrome({html,collectionId,math,titleFallback,portable}){
  const {readStructuredHTML}=await import('/foundation/structured/table-clipboard.js');
  const {sanitizeStructuredInlineHTML}=await import('/foundation/structured/sanitization-policy.js');
  const {validateStructuredBlocks}=await import('/foundation/structured/schema-validation.js');
  const template=document.createElement('template');template.innerHTML=html;
  const inlineMath=/(^|[^\\$])(\$\$?)((?:\\[\s\S]|[^$\\])+?)\2(?!\$)/g;
  const tagName='h1,h2,h3,h4,h5,h6,p,li,td,th,table,blockquote,aside,details,pre,hr';
  const sourceWarnings=[];
  for(const element of template.content.querySelectorAll('script,iframe,object,embed,svg,math,img,link,form,style')){
    sourceWarnings.push({code:'SOURCE_ELEMENT_REQUIRES_REVIEW',tag:element.tagName.toLowerCase()});
  }
  if(math){
    const walker=document.createTreeWalker(template.content,NodeFilter.SHOW_TEXT);
    const textNodes=[];for(let node=walker.nextNode();node;node=walker.nextNode())textNodes.push(node);
    for(const node of textNodes){
      if(node.parentElement?.closest('code,pre,[data-cep-math],script,style')||!node.data.includes('$'))continue;
      const fragment=document.createDocumentFragment();let offset=0;
      for(const match of node.data.matchAll(inlineMath)){
        const formula=match[3];
        if(!formula.trim()||/^\d+(?:[.,]\d+)?$/.test(formula.trim()))continue;
        fragment.append(node.data.slice(offset,match.index+match[1].length));
        const span=document.createElement('span');span.dataset.cepMath=match[2].length===2?'display':'inline';span.textContent=formula;fragment.append(span);
        offset=match.index+match[0].length;
      }
      if(offset){fragment.append(node.data.slice(offset));node.replaceWith(fragment);}
    }
  }
  const title=template.content.querySelector('h1')?.textContent?.trim()||titleFallback;
  const units=[{name:'index',nodes:[]}];
  const unitHeading=new RegExp('^'+collectionId+'[-.]U(\\d{1,3})\\b','i');
  const names=new Map();
  for(const node of [...template.content.childNodes]){
    let name=null;
    if(node.nodeType===1){
      const match=!portable&&node.matches('h2,h3')&&unitHeading.exec(node.textContent.trim());
      const anchor=node.matches('a[id]')?node:node.matches('p,div')&&node.querySelector(':scope > a[id^="unit-"]:first-child');
      if(match)name=collectionId+'-U'+match[1];
      else if(!portable&&collectionId.startsWith('M')&&anchor&&/^unit-[ILP]\d+(?:-[\w]+)?$/i.test(anchor.id))name=anchor.id.toLowerCase();
    }
    if(name){
      const count=(names.get(name)||0)+1;names.set(name,count);
      if(count>1)sourceWarnings.push({code:'REPEATED_UNIT_ANCHOR',name,occurrence:count});
      units.push({name:count===1?name:name+'-'+count,nodes:[]});
    }
    units.at(-1).nodes.push(node);
  }
  const links=[],targets=[],documents=[],formulas=[];
  const conservation={units:0,sourceCharacters:0,nativeCharacters:0,codeBlocks:0};
  const textReader=document.createElement('template');
  const markupText=markup=>{
    textReader.innerHTML=markup||'';
    return textReader.content.textContent;
  };
  function nativeText(blocks){
    return blocks.map(block=>{
      const lead=block.type==='code'?block.codeText:markupText(block.type==='toggle'?block.titleHtml:block.html);
      return (block.table?.caption||'')+lead+nativeText(block.children||[]);
    }).join('');
  }
  const visibleCharacters=text=>text.replace(/https?:\/\/(?:drive\.google\.com|docs\.google\.com|drive\.usercontent\.google\.com|drive\.googleusercontent\.com)[^\s<>"']*/gi,'Source reference').replace(/\s+/gu,'');
  const slugCounts=new Map();
  const makeSlug=text=>text.toLowerCase().replace(/[^\p{L}\p{N}\p{M}_\s-]/gu,'').replace(/\s/g,'-');
  for(const unit of units){
    const section=document.createElement('div');section.append(...unit.nodes);
    const unitId=portable?.id??'koc-'+collectionId.toLowerCase()+'-'+unit.name.toLowerCase();
    const surface=portable?.surface??(unit.name==='index'?'library':'learn');
    const unitTitle=unit.name==='index'?title:section.querySelector('h2,h3,h4,h5,h6')?.textContent?.trim()||unit.name;
    const markers=new Map();
    const anchorAliases=new Map();
    const meaningful=node=>Boolean(node?.textContent?.trim()||node?.matches?.('table,hr,pre'));
    const register=(element,alias,explicit=false)=>{
      if(!element||!alias)return;
      if(!markers.has(element))markers.set(element,String(markers.size+1));
      const key=markers.get(element);element.dataset.cepImportSource=key;
      if(!anchorAliases.has(key))anchorAliases.set(key,new Map());
      const aliases=anchorAliases.get(key);
      aliases.set(alias,explicit||aliases.get(alias)||false);
    };
    const substantive=[...section.querySelectorAll(tagName)].filter(meaningful);
    for(const element of section.querySelectorAll('[id],a[name]')){
      const alias=element.id||element.getAttribute('name');
      const containing=element.closest(tagName);
      const target=containing&&meaningful(containing)?containing:
        substantive.find(next=>element.compareDocumentPosition(next)&Node.DOCUMENT_POSITION_FOLLOWING);
      register(target,alias,true);
    }
    for(const element of section.querySelectorAll('h1,h2,h3,h4,h5,h6')){
      const text=element.textContent.trim(),slug=makeSlug(text);
      if(!slug)continue;
      const count=slugCounts.get(slug)||0;slugCounts.set(slug,count+1);
      const implicit=count?slug+'-'+count:slug;
      register(element,implicit);
      const unitIdMatch=unitHeading.exec(text);
      if(unitIdMatch){
        const identity=collectionId+'-U'+unitIdMatch[1];
        register(element,identity,true);
        const label=text.slice(unitIdMatch[0].length).replace(/^[\s:–—-]+/,'');
        if(label){
          const slug=makeSlug(label);
          register(element,identity.toLowerCase()+'--'+slug);
          register(element,identity.toLowerCase()+'-'+slug);
        }
      }
    }
    for(const anchor of section.querySelectorAll('a[href]')){
      const href=anchor.getAttribute('href')||'',label=anchor.textContent;
      const id=links.length;
      links.push({id,href,label,documentId:unitId,surface});
      anchor.setAttribute('href','#cep-import-link-'+id);
      if(/^https?:\/\/(?:drive\.google\.com|docs\.google\.com|drive\.usercontent\.google\.com|drive\.googleusercontent\.com)/i.test(label.trim()))anchor.textContent='Source reference';
    }
    for(const span of section.querySelectorAll('[data-cep-math]'))formulas.push({unitId,source:span.textContent,display:span.dataset.cepMath==='display'});
    const sourceCodes=[...section.querySelectorAll('pre')].map(pre=>{
      const copy=pre.cloneNode(true);
      copy.querySelectorAll('br').forEach(br=>br.replaceWith(document.createTextNode('\n')));
      return copy.textContent;
    });
    const targetCodes=[];
    let sequence=0;
    const blocks=readStructuredHTML(section.innerHTML,document,markup=>sanitizeStructuredInlineHTML(markup).html,{
      explicit:true,allocateId:()=>unitId+'-b'+(++sequence),
      onBlock:(element,block)=>{
        if(block.type==='code')targetCodes.push(block.codeText);
        for(const [alias,explicit] of anchorAliases.get(element.dataset.cepImportSource)||[]){
          targets.push({alias,explicit,documentId:unitId,surface,blockId:block.id});
        }
      }
    })||[];
    if(!blocks.length){
      sourceWarnings.push({code:'EMPTY_OR_UNREPRESENTED_UNIT',name:unit.name});
      continue;
    }
    const validation=validateStructuredBlocks(blocks);
    if(!validation.ok)sourceWarnings.push(...validation.issues.map(issue=>({...issue,unitId})));
    const comparableSource=section.cloneNode(true);
    comparableSource.querySelectorAll('hr').forEach(rule=>rule.replaceWith(document.createTextNode('────────')));
    const sourceText=visibleCharacters(comparableSource.textContent),targetText=visibleCharacters(nativeText(blocks));
    conservation.units++;conservation.codeBlocks+=sourceCodes.length;
    conservation.sourceCharacters+=sourceText.length;conservation.nativeCharacters+=targetText.length;
    if(sourceText!==targetText){
      let offset=0;while(offset<sourceText.length&&sourceText[offset]===targetText[offset])offset++;
      sourceWarnings.push({code:'READABLE_TEXT_ORDER_MISMATCH',unitId,offset,sourceCharacters:sourceText.length,nativeCharacters:targetText.length});
    }
    if(JSON.stringify(sourceCodes)!==JSON.stringify(targetCodes))sourceWarnings.push({code:'CODE_WHITESPACE_OR_ORDER_MISMATCH',unitId});
    documents.push({id:unitId,surface,unit:unit.name,title:unitTitle,blocks,blockCount:sequence});
  }
  return {title,documents,targets,links,formulas,sourceWarnings,conservation};
}

const descend=blocks=>blocks.flatMap(block=>[block,...descend(block.children||[])]);
const groupBy=(values,key)=>{
  const groups=new Map();
  for(const value of values){
    const id=key(value);
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(value);
  }
  return groups;
};

function retainIdentities(doc,basis,targets,priorAnchors,priorHighWater){
  const next=descend(doc.blocks),prior=descend(basis.blocks);
  const nextById=new Map(next.map(block=>[block.id,block])),priorById=new Map(prior.map(block=>[block.id,block]));
  const bindings=new Map(),used=new Set(),fingerprints=new WeakMap();
  const stripHref=html=>typeof html==='string'?html.replace(/ href="[^"]*"/g,''):html;
  const fingerprint=block=>{
    if(!fingerprints.has(block))fingerprints.set(block,digest(JSON.stringify([
      block.type,block.headingLevel,stripHref(block.html),stripHref(block.titleHtml),block.codeText,block.language,
      block.table?.caption,block.table?.rows.length,block.table?.columns.length,block.cell?.semantics?.key,
      block.children?.map(fingerprint)
    ])));
    return fingerprints.get(block);
  };
  function bind(current,previous){
    if(current?.type!==previous?.type||!current||!previous)return false;
    if(bindings.has(current.id))return bindings.get(current.id)===previous.id;
    if(used.has(previous.id))return false;
    bindings.set(current.id,previous.id);used.add(previous.id);
    return true;
  }
  const explicit=anchors=>groupBy(anchors.filter(anchor=>anchor.explicit),anchor=>anchor.alias);
  const oldAliases=explicit(priorAnchors);
  for(const [alias,rows] of explicit(targets)){
    const old=oldAliases.get(alias);
    if(rows.length!==1||old?.length!==1)continue;
    const current=nextById.get(rows[0].blockId),previous=priorById.get(old[0].blockId);
    if(!bind(current,previous))throw Error('KNOWLEDGE_EXPLICIT_ANCHOR_IDENTITY_CONFLICT:'+doc.id+':'+alias);
  }

  function matchSiblings(current,previous){
    const old=groupBy(previous.filter(block=>!used.has(block.id)),fingerprint);
    const candidates=groupBy(current.filter(block=>!bindings.has(block.id)),fingerprint);
    for(const [key,blocks] of candidates){
      const matches=old.get(key);
      if(blocks.length===1&&matches?.length===1)bind(blocks[0],matches[0]);
    }
    const preservedOrder=current.length===previous.length&&current.every((block,index)=>
      bindings.get(block.id)===previous[index].id||fingerprint(block)===fingerprint(previous[index]));
    if(preservedOrder)current.forEach((block,index)=>bind(block,previous[index]));
    for(const block of current){
      const original=priorById.get(bindings.get(block.id));
      if(!original||!block.children||!original.children)continue;
      if(block.table&&fingerprint(block)===fingerprint(original)){
        for(const axis of ['rows','columns'])block.table[axis].forEach((item,index)=>bindings.set(item.id,original.table[axis][index].id));
      }
      matchSiblings(block.children,original.children);
    }
  }
  matchSiblings(doc.blocks,basis.blocks);

  const prefix=doc.id+'-b';
  const allIdentities=prior.flatMap(block=>[block.id,...(block.table?.rows||[]).map(row=>row.id),...(block.table?.columns||[]).map(column=>column.id)]);
  let highWater=allIdentities.reduce((highest,id)=>id.startsWith(prefix)?Math.max(highest,Number(id.slice(prefix.length))||0):highest,priorHighWater||0);
  doc.blocks=reseedStructuredBlocks(doc.blocks,id=>{
    if(!bindings.has(id))bindings.set(id,prefix+(++highWater));
    return bindings.get(id);
  });
  for(const target of targets)target.blockId=bindings.get(target.blockId);
  const retained=new Set(bindings.values());
  const aliasKeys=new Set(targets.map(target=>target.alias.toLowerCase()));
  for(const alias of priorAnchors){
    if(!retained.has(alias.blockId)||aliasKeys.has(alias.alias.toLowerCase()))continue;
    targets.push({...alias});
    aliasKeys.add(alias.alias.toLowerCase());
  }
  doc.blockCount=Math.max(doc.blockCount,highWater);
}

async function readPrevious(directory){
  if(!directory)return new Map();
  const manifest=await json(resolve(directory,'manifest.json'));
  if(manifest.schema!==prepareSchema||!Array.isArray(manifest.collections)||!manifest.collections.filter(row=>identifier.test(row.collectionId)).every(row=>
    row.file===row.collectionId+'.json'&&Array.isArray(row.identityAnchors)&&row.identityHighWater)){
    throw Error('PREVIOUS_KNOWLEDGE_IDENTITY_MANIFEST_REQUIRED');
  }
  return new Map(manifest.collections.filter(row=>identifier.test(row.collectionId)).map(row=>[row.collectionId,row]));
}

// Historic C05 fragments came from the accepted source's earlier named route.
// Their unit keys survive the title edits in the owner-supplied replacement.
const c05Aliases=new Map([
  ['c05-u07-numerical-algorithms-fixed-width-arithmetic-and-error-handling','C05-U07'],
  ['c05-u15-concurrency-synchronization-atomicity-and-memory-ordering','C05-U15'],
  ['c05-u15--concurrency-synchronization-atomicity-and-memory-ordering','C05-U15'],
  ['c05-u05-graph-traversal-shortest-paths-and-heuristic-search','C05-U05'],
  ['c05-u01-algorithm-correctness-invariants-complexity-and-termination','C05-U01']
]);

function anchorMaps(targets){
  const anchors=new Map(),folded=new Map();
  for(const target of targets)for(const [map,key] of [[anchors,target.alias],[folded,target.alias.toLowerCase()]]){
    const current=map.get(key)||[];
    if(!current.some(item=>item.documentId===target.documentId&&item.blockId===target.blockId))map.set(key,[...current,target]);
  }
  return {anchors,folded};
}

function mapLinks(entry,parsed,aliases,byCollection,stats,issues,{resolveNamedUnits=false}={}){
  const linkTargets=new Map();
  const startPath='/'+entry.packet_path;
  for(const link of parsed.links){
    const {href,label,id}=link;
    let destination=null,url;
    try{url=new URL(href,'https://cep-input.invalid'+startPath);}catch{}
    let classification='REVIEW_REQUIRED',fragment='';
    if(url){
      try{fragment=decodeURIComponent(url.hash.slice(1));}catch{fragment=url.hash.slice(1);}
      if(storageHost(url.hostname)){
        const id=(/\/(?:d|folders)\/([\w-]+)/.exec(url.pathname)||[])[1]||url.searchParams.get('id');
        destination=aliases.drive.get(id);
        if(!destination)classification='SOURCE_PROVENANCE';
      }else if(url.hostname==='cep-input.invalid'){
        let path;
        try{path=decodeURIComponent(url.pathname).replace(/^\//,'');}catch{path=url.pathname.slice(1);}
        destination=aliases.path.get(path)||aliases.path.get(entry.program+'/'+posix.basename(path));
        if(!destination&&/\.md$/i.test(path))destination=aliases.basename.get(posix.basename(path));
        if(!destination&&aliases.provenance.get(entry.collection_id)?.has(href))classification='SOURCE_PROVENANCE';
      }else if(['https:','http:'].includes(url.protocol)&&!url.username&&!url.password){
        linkTargets.set(id,{href,label});stats.external++;continue;
      }else if(url.protocol==='mailto:'){
        classification='SOURCE_PROVENANCE';
      }
    }
    let target;
    if(destination==='C05'&&!byCollection.has(destination))classification='PENDING_C05';
    else if(destination&&byCollection.has(destination)){
      const collection=byCollection.get(destination);
      const explicitUnit=!fragment&&resolveNamedUnits&&destination==='C05'&&/^\s*(C05-U\d{2})(?=\s*[:–—-])/i.exec(label)?.[1];
      if(fragment||explicitUnit){
        const lookup=fragment||explicitUnit;
        const historic=destination==='C05'&&c05Aliases.get(lookup.toLowerCase());
        const exact=collection.anchors.get(lookup)||collection.folded.get(lookup.toLowerCase())||
          (historic?collection.anchors.get(historic):undefined);
        if(exact?.length===1)target=exact[0];
        else classification=exact?.length?'AMBIGUOUS_ANCHOR':'MISSING_ANCHOR';
      }else target=collection.documents[0];
    }
    if(target){
      const targetDocument=target.documentId||target.id;
      const params=new URLSearchParams({surface:target.surface,sourceDocumentId:targetDocument});
      const hash=target.blockId?'#block-'+encodeURIComponent(target.blockId):'';
      linkTargets.set(id,{href:targetDocument===link.documentId&&hash?hash:'/?'+params.toString()+hash,label});
      stats.resolved++;continue;
    }
    const item={documentId:link.documentId,label:storagePattern.test(label)?'Source reference':label,
      classification,targetCollectionId:destination??null,fragment:fragment||null,
      sourceLocator:entry.logical_id,hrefOrdinal:id};
    storagePattern.lastIndex=0;
    if(classification==='PENDING_C05')stats.pending++;
    else if(classification==='SOURCE_PROVENANCE')stats.provenance++;
    else issues.push(item);
    linkTargets.set(id,{href:null,label,item});
  }
  return linkTargets;
}

function installLinks(doc,linkTargets){
  const citations=[];
  const pending=[doc.blocks];
  while(pending.length){
    const block=pending.pop();
    if(Array.isArray(block)){pending.push(...block);continue;}
    if(block.children)pending.push(block.children);
    for(const key of ['html','titleHtml','title']){
      if(typeof block[key]!=='string')continue;
      block[key]=block[key].replace(/ href="#cep-import-link-(\d+)"/g,(_,id)=>{
        const link=linkTargets.get(Number(id));
        if(!link?.href){if(link?.item)citations.push({...link.item,blockId:block.id});return '';}
        return ' href="'+escape(link.href)+'"';
      }).replace(storagePattern,'Source reference');
    }
  }
  return citations;
}

async function prepare(inputPath,outputPath,previousPath,current=null){
  const previous=await readPrevious(previousPath);
  const manifest=await json(resolve(inputPath,'manifest.json')),index=await json(resolve(inputPath,'reference_index.json'));
  if(manifest.schema!=='cep.knowledge-input.packet.v1'||index.schema!=='cep.knowledge-input.reference-index.v1'&&
    (!Array.isArray(index.collection_aliases)||!Array.isArray(index.drive_aliases)))throw Error('KNOWLEDGE_PACKET_SHAPE_REQUIRED');
  const entries=manifest.collections;
  if(!Array.isArray(entries)||entries.length===0||entries.some(row=>!identifier.test(row.collection_id)||row.status!=='OWNER_ACCEPTED_INPUT')||
    new Set(entries.map(row=>row.collection_id)).size!==entries.length)throw Error('VERIFIED_COLLECTION_INVENTORY_REQUIRED');
  const alias={path:new Map(),drive:new Map(),basename:new Map(),provenance:new Map()};
  const collectionForPath=new Map();
  for(const row of index.collection_aliases){
    if(row.packet_path){
      alias.path.set(row.packet_path,row.collection_id);
      const name=basename(row.packet_path);
      alias.basename.set(name,alias.basename.has(name)&&alias.basename.get(name)!==row.collection_id?null:row.collection_id);
    }
    if(row.koc_path){collectionForPath.set(row.koc_path,row.collection_id);const name=posix.basename(row.koc_path);alias.basename.set(name,alias.basename.has(name)&&alias.basename.get(name)!==row.collection_id?null:row.collection_id);}
    if(row.provider_file_id)alias.drive.set(row.provider_file_id,row.collection_id);
  }
  for(const row of index.drive_aliases){const collection=collectionForPath.get(row.route?.koc_path);if(collection)alias.drive.set(row.provider_id,collection);}
  for(const row of index.local_link_candidates||[]){
    if(row.target_status!=='OUTSIDE_CORPUS_OR_UNRESOLVED'||
      !/^(?:\.\.\/\.\.\/knowledge\/[^/]+\/document\.md|\.\.\/English_Study_Library\.html|plan\.md)(?:#|$)/.test(row.original_href))continue;
    if(!alias.provenance.has(row.source))alias.provenance.set(row.source,new Set());
    alias.provenance.get(row.source).add(row.original_href);
  }
  const changed=new Set(entries.filter(entry=>previous.get(entry.collection_id)?.sourceSha256!==entry.sha256).map(entry=>entry.collection_id));
  const touched=new Set(changed);
  if(current){
    const selectedIds=new Set(entries.map(entry=>entry.collection_id));
    if([...previous.keys()].some(id=>identifier.test(id)&&!selectedIds.has(id)))throw Error('KNOWLEDGE_IN_PLACE_REMOVAL_REQUIRES_EXPLICIT_MIGRATION');
    for(const entry of entries)if((await stat(safePath(inputPath,entry.packet_path))).size!==entry.bytes)throw Error('SOURCE_SIZE_MISMATCH:'+entry.collection_id);
    for(const link of index.local_link_candidates??[])if(changed.has(link.target_collection_candidate))touched.add(link.source);
    for(const link of index.drive_occurrences??[])if(changed.has(alias.drive.get(link.provider_id)))touched.add(link.source);
    const priorGraph=await validatePackage(outputPath,current.manifest);
    for(const link of priorGraph.links){
      if(changed.has(priorGraph.known.get(link.documentId)?.collectionId))touched.add(priorGraph.known.get(link.sourceDocumentId)?.collectionId);
    }
      if(!touched.size){
      if(priorGraph.missing.length)throw Error('KNOWLEDGE_EXISTING_PACKAGE_REFERENCES_INVALID');
      const manifest=structuredClone(current.manifest),overlay=new Map();
      if(manifest.kocReaderPolicy!==kocReaderPolicy){
        const projection=await projectKocReaderContent(outputPath,manifest,overlay);
        manifest.kocReaderPolicy=kocReaderPolicy;
        if(manifest.domainArtifacts?.length){
          const {entry,bytes}=await buildNativeKnowledgeDomains(outputPath,current,manifest,overlay);
          overlay.set(entry.file,bytes);manifest.domainArtifacts=[entry];
        }
        const checked=await validatePackage(outputPath,manifest,overlay);
        if(checked.missing.length||checked.linkStats.pending)throw Error('KNOWLEDGE_READER_PROJECTION_GRAPH_INVALID');
        manifest.linkStats=checked.linkStats;
        await publishPackage(outputPath,current,manifest,overlay);
        console.log(JSON.stringify({status:manifest.preparationStatus,path:outputPath,changed:[...overlay.keys()],projection,links:checked.linkStats},null,2));
        return;
      }
      console.log(JSON.stringify({status:manifest.preparationStatus,path:outputPath,changed:[],reused:manifest.collections.length,links:priorGraph.linkStats},null,2));
      return;
    }
  }
  const byCollection=new Map(),issues=[],stats={external:0,resolved:0,pending:0,provenance:0},mathErrors=[];
  if(current)for(const [id,row] of previous)if(!touched.has(id)){
    byCollection.set(id,{...anchorMaps(row.identityAnchors),documents:[{id:'koc-'+id.toLowerCase()+'-index',surface:'library'}]});
  }
  const {server,base}=await startParserServer();
  let browser;
  try{
    browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--disable-component-update']});
    const page=await browser.newPage();
    await page.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
    await page.goto(base);
    for(const entry of entries){
      if(current&&!touched.has(entry.collection_id))continue;
      const raw=await readFile(safePath(inputPath,entry.packet_path));
      if(raw.length!==entry.bytes||digest(raw)!==entry.sha256)throw Error('SOURCE_DIGEST_MISMATCH:'+entry.collection_id);
      const source=new TextDecoder('utf-8',{fatal:true}).decode(raw);
      const math=/(?:\$\$[\s\S]{0,200}\\(?:frac|sum|begin|int|sqrt))|(?:\$[^\n$]{0,100}\\(?:operatorname|frac|sum|mathbb|le|ge)\b)/.test(source);
      const html=createStructuredMarkdownParser(Marked).parse(source,{async:false});
      const parsed=await page.evaluate(convertInChrome,{html,collectionId:entry.collection_id,math,titleFallback:basename(entry.packet_path,'.md')});
      const previousRow=previous.get(entry.collection_id);
      const identityReconciled=Boolean(previousRow);
      if(identityReconciled){
        const bytes=await readFile(safePath(previousPath,previousRow.file));
        if(digest(bytes)!==previousRow.sha256)throw Error('PREVIOUS_COLLECTION_DIGEST_MISMATCH:'+entry.collection_id);
        const packet=JSON.parse(bytes);
        if(packet.source.logicalId!==entry.logical_id)throw Error('PREVIOUS_COLLECTION_SOURCE_MISMATCH:'+entry.collection_id);
        const byDocument=groupBy(parsed.targets,target=>target.documentId);
        const oldAnchors=groupBy(previousRow.identityAnchors,target=>target.documentId);
        const oldDocuments=new Map(packet.units.map(({document})=>[document.id,document]));
        for(const doc of parsed.documents){
          const basis=oldDocuments.get(doc.id);
          if(basis)retainIdentities(doc,basis,byDocument.get(doc.id)||[],oldAnchors.get(doc.id)||[],previousRow.identityHighWater[doc.id]);
        }
      }
      for(const issue of parsed.sourceWarnings)issues.push({collectionId:entry.collection_id,...issue});
      for(const formula of parsed.formulas){
        try{katex.renderToString(formula.source,{output:'mathml',displayMode:formula.display,throwOnError:true,trust:false});}
        catch(error){mathErrors.push({collectionId:entry.collection_id,unitId:formula.unitId,formulaDigest:digest(formula.source),reason:String(error.message).slice(0,200)});}
      }
      byCollection.set(entry.collection_id,{...parsed,...anchorMaps(parsed.targets),identityReconciled});
      console.error(JSON.stringify({phase:'parse',collectionId:entry.collection_id,units:parsed.documents.length,formulas:parsed.formulas.length,links:parsed.links.length}));
    }
  }finally{
    await browser?.close();
    await new Promise(ok=>server.close(ok));
  }
  await mkdir(outputPath,{recursive:true});
  const collections=[],overlay=new Map(),changedDocuments={};
  for(const entry of entries){
    const prior=previous.get(entry.collection_id);
    if(current&&!touched.has(entry.collection_id)){collections.push(prior);continue;}
    const parsed=byCollection.get(entry.collection_id),linkTargets=mapLinks(entry,parsed,alias,byCollection,stats,issues,{resolveNamedUnits:!!current});
    const source={logicalId:entry.logical_id,collectionId:entry.collection_id,program:entry.program,path:entry.koc_path,
      sha256:entry.sha256,bytes:entry.bytes,sourceModified:entry.source_modified_utc,providerFileId:entry.provider_file_id};
    const units=parsed.documents.map((doc,order)=>{
      const citations=installLinks(doc,linkTargets);
      const knowledge={schema:prepareSchema,source,unit:doc.unit,order,collectionTitle:parsed.title,citations};
      const document={id:doc.id,title:doc.title,titleDirection:'auto',blocks:doc.blocks,
        tags:[entry.program,entry.collection_id],knowledge,
        provenance:{classification:'PREPARED_KOC_LEARNING',canonicalSourceAdmitted:false,
          surface:doc.surface,collectionId:entry.collection_id,sourceIdentity:entry.logical_id}};
      document.revision='koc-'+digest(JSON.stringify(document)).slice(0,32);
      return {surface:doc.surface,document};
    });
    const payload={schema:prepareSchema,collectionId:entry.collection_id,source,units};
    const file=entry.collection_id+'.json',bytes=JSON.stringify(payload)+'\n';
    const sha256=digest(bytes);
    if(current&&sha256===prior?.sha256){collections.push(prior);continue;}
    if(current){
      overlay.set(file,Buffer.from(bytes));
      const basis=prior?(await loadNativeCollection(outputPath,prior)).payload.units:[];
      const previousById=new Map(basis.map(({document})=>[document.id,document]));
      if(basis.some(({document})=>!units.some(unit=>unit.document.id===document.id)))throw Error('KNOWLEDGE_DOCUMENT_REMOVAL_REQUIRES_EXPLICIT_MIGRATION:'+entry.collection_id);
      changedDocuments[entry.collection_id]=[];
      const previousContentDigests={...prior?.previousContentDigests};
      for(const {document} of units){
        const old=previousById.get(document.id);
        if(document.revision===old?.revision)continue;
        changedDocuments[entry.collection_id].push(document.id);
        if(old){
          const retained=previousContentDigests[document.id]??[];
          previousContentDigests[document.id]=[...new Set([nativeKnowledgeContentDigest(old),...retained])];
        }
      }
      collections.push({collectionId:entry.collection_id,file,sha256,units:units.length,
        blocks:parsed.documents.reduce((total,doc)=>total+descend(doc.blocks).length,0),formulas:parsed.formulas.length,anchors:parsed.targets.length,
        sourceSha256:entry.sha256,identityReconciled:parsed.identityReconciled,conservation:parsed.conservation,
        identityAnchors:parsed.targets,identityHighWater:Object.fromEntries(parsed.documents.map(doc=>[doc.id,doc.blockCount])),previousContentDigests});
      continue;
    }
    await writeFile(safePath(outputPath,file),bytes,{encoding:'utf8'});
    collections.push({collectionId:entry.collection_id,file,sha256,units:units.length,
      blocks:parsed.documents.reduce((total,doc)=>total+descend(doc.blocks).length,0),formulas:parsed.formulas.length,anchors:parsed.targets.length,
      sourceSha256:entry.sha256,identityReconciled:parsed.identityReconciled,conservation:parsed.conservation,
      identityAnchors:parsed.targets,identityHighWater:Object.fromEntries(parsed.documents.map(doc=>[doc.id,doc.blockCount]))});
  }
  if(current)collections.push(...current.manifest.collections.filter(row=>!identifier.test(row.collectionId)));
  const findings=[...(current?.manifest.findings.filter(issue=>!touched.has(issue.collectionId))??[]),...issues];
  const formulaErrors=[...(current?.manifest.mathErrors.filter(issue=>!touched.has(issue.collectionId))??[]),...mathErrors];
  const report={schema:prepareSchema,collections,linkStats:stats,findings,mathErrors:formulaErrors,
    preparationStatus:findings.length||formulaErrors.length?'REVIEW_REQUIRED':'PREPARED',staged:false,committed:false};
  report.collections=report.collections.map(row=>({...row}));
  const projection=await projectKocReaderContent(outputPath,report,overlay);
  report.kocReaderPolicy=kocReaderPolicy;
  if(current){
    if(current.manifest.domainArtifacts?.length){
      const domainRow=current.manifest.domainArtifacts[0];
      const former=await json(safePath(outputPath,domainRow.file));
      const domainAffected=former.artifacts.some(record=>record.references.some(ref=>overlay.has(ref.collectionId+'.json')));
      if(domainAffected){
        const {entry,bytes}=await buildNativeKnowledgeDomains(outputPath,current,report,overlay);
        if(entry.sha256!==domainRow.sha256)overlay.set(entry.file,bytes);
        report.domainArtifacts=[entry];
      }else report.domainArtifacts=current.manifest.domainArtifacts;
    }
    const checked=await validatePackage(outputPath,report,overlay);
    if(checked.missing.length||report.preparationStatus!=='PREPARED'||byCollection.has('C05')&&checked.linkStats.pending){
      console.error(JSON.stringify({findings,mathErrors:formulaErrors,missing:checked.missing,linkStats:checked.linkStats},null,2));
      throw Error('KNOWLEDGE_INCREMENTAL_GRAPH_REQUIRES_REVIEW');
    }
    report.linkStats=checked.linkStats;
    await publishPackage(outputPath,current,report,overlay);
  }else{
    const checked=await validatePackage(outputPath,report,overlay);
    if(checked.missing.length||checked.linkStats.pending)throw Error('KNOWLEDGE_READER_PROJECTION_GRAPH_INVALID');
    report.linkStats=checked.linkStats;
    for(const [file,bytes] of overlay)await writeFile(resolve(outputPath,file),bytes);
    await writeFile(resolve(outputPath,'manifest.json'),JSON.stringify(report,null,2)+'\n',{encoding:'utf8'});
  }
  console.log(JSON.stringify({status:report.preparationStatus,path:outputPath,collections:collections.length,
    units:collections.reduce((total,row)=>total+row.units,0),links:report.linkStats,findings:findings.length,mathErrors:formulaErrors.length,projection,
    ...(current?{parsed:[...touched],changed:[...overlay.keys()],reused:entries.length-overlay.size,changedDocuments}:{})},null,2));
}

const {positionals:[input,output,...extra],values:{previous,'in-place':inPlace}}=parseArgs({allowPositionals:true,options:{previous:{type:'string'},'in-place':{type:'boolean'}}});
if(!input||!output||extra.length||inPlace&&previous)throw Error('USAGE: node tools/prepare-native-knowledge.mjs INPUT_PACKET OUTPUT_DIRECTORY [--in-place | --previous PREVIOUS_IMPORT_DIRECTORY]');
const outputPath=resolve(output),previousPath=previous?resolve(previous):null;
const inputPath=resolve(input),inputManifest=await json(resolve(inputPath,'manifest.json'));
if(inputManifest.schema===portableInputSchema){
  if(previous)throw Error('PORTABLE_KNOWLEDGE_USE_IN_PLACE_FOR_UPDATES');
  const {server,base}=await startParserServer();
  let browser;
  try{
    browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--disable-component-update']});
    const page=await browser.newPage();
    await page.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
    await page.goto(base);
    const convert=(html,portable,titleFallback)=>page.evaluate(convertInChrome,{html,collectionId:'',math:false,titleFallback,portable});
    await preparePortableKnowledge({inputPath,outputPath,inputManifest,inPlace,convert,retainIdentities,
      parseMarkdown:source=>createStructuredMarkdownParser(Marked).parse(source,{async:false})});
  }finally{
    await browser?.close();
    await new Promise(ok=>server.close(ok));
  }
}
else if(inPlace||previousPath===outputPath)await withPackageUpdate(outputPath,current=>prepare(inputPath,outputPath,outputPath,current));
else await prepare(resolve(input),outputPath,previousPath);
