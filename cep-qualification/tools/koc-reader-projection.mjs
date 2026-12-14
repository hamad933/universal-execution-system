import {loadNativeCollection,sha256} from './native-knowledge-package.mjs';
import {nativeKnowledgeContentDigest} from '../stack/local-runtime/persistence/native-knowledge-admission.mjs';
import {structuredLocalAnchorId,structuredQualifiedReference} from '../dist/foundation/structured/sanitization-policy.js';

export const kocReaderPolicy='koc.reader-semantics.v7';
export const kocCollection=/^[CM]\d{2}$/;
const structuredCode=/\b(?:[CM]\d{2}[.-]U\d{1,3}|L\d+-section-\d+|koc-[cm]\d{2}-[a-z0-9.-]+)\b/gi;
const bareSource=/\b[CM]\d{2}\b/g;
const sourceStorage=/https?:\/\/(?:drive\.google\.com|docs\.google\.com|drive\.usercontent\.google\.com|drive\.googleusercontent\.com)[^\s<>"']*/gi;
const frontDesignator=/^\s*(?:(?:[CMK]\d{2}(?:[-.]U\d{1,3})?|L\d+-section-\d+)\s*[:–—-]\s*|U\d{2,3}\b\s*(?:[:–—-]\s*)?)/i;
const tailDesignator=/\s*[:–—-]\s*L\d+-section-\d+\s*$/i;
const sourceContext=/related (?:treatments|foundations|knowledge)|reading (?:relationships|connections)|\b(?:collection|unit|treatment|chapter|reading|see|cf\.)\s+[CM]\d|انظر|get details in/i;
const custodyLabel=/^(?:scientific provenance and retrieval|canonical knowledge binding|canonical related treatment keys|independent-home dependencies|canonical retrieval by question|owning QA(?: revision)?|logical document(?: id)?|bound source SHA-256|matched document SHA-256|QA SHA-256|retrieval key|ingestion key|source locator)(?=\s*[:—–]|\s*$)/i;
const custodyColumn=/^(?:(?:stable )?logical (?:document )?(?:id|key)|primary logical id|owning QA(?: identified here)?|(?:ingestion|retrieval|entry|source) (?:id|key|locator)|provider (?:id|file id))$/i;
const provenanceDigest=/^(?:(?:bound|matched|source|snapshot|QA|document|whole-file) )*(?:document )?SHA-256$/i;
const unlabelled=/^(?:[CMK]\d{2}(?:[-.]U\d{1,3})?|U\d{2,3}|L\d+-section-\d+|koc-[a-z0-9.-]+)$/i;
const unitLocator=/\bU\d{2,3}\b/g;
const qaEntry=/^k\d{2}-[a-z][a-z0-9-]{12,}$/;
const historicalHomes=new Map([
  ['K01','Mathematics and Statistics'],['K03','Cryptography and Data Protection'],
  ['K05','Software and Programming'],['K09','Malware and Binary Analysis'],['K10','Networks and Communications'],
  ['K02','the operating-systems treatment'],['K06','the transaction and concurrency treatment'],
  ['K11','the identity and access treatment'],['K13','the governance and professional ethics treatment']
]);
const htmlToken=/<(?:[^>"']|"[^"]*"|'[^']*')+>|[^<]+|</gu;
const walk=function*(blocks){for(const block of blocks){yield block;if(block.children)yield* walk(block.children);}};
const escape=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const plain=html=>String(html||'').replace(/<[^>]*>/g,'').replace(/&(?:amp|lt|gt|quot|nbsp|#39);/g,entity=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&nbsp;':' ','&#39;':"'"}[entity]));
const cleanLabel=label=>label.replace(frontDesignator,'').replace(tailDesignator,'').replace(/\s*\(K\d{2}\)\s*$/i,'').trim()||label.trim();
const targetKey=(documentId,blockId)=>documentId+'#'+blockId;
const withoutNativeCollectionPrefix=(visible,reference)=>{
  const home=/^koc-([cm]\d{2})-/i.exec(reference?.documentId??'')?.[1];
  if(!home||unlabelled.test(visible)||visible.slice(0,home.length).toLowerCase()!==home.toLowerCase()||!/^\s/.test(visible.slice(home.length)))return visible;
  return visible.slice(home.length).trimStart();
};
const labelField=block=>block.titleHtml??block.html??block.title;

function addAlias(index,alias,target){
  const key=alias.toLowerCase();
  const same=index.get(key)??new Map();
  same.set(targetKey(target.documentId,target.blockId),target);index.set(key,same);
}

export async function projectKocReaderContent(root,manifest,overlay){
  // A policy-only upgrade must not replay unrelated reader transforms on accepted content.
  const repairV6Only=manifest.kocReaderPolicy==='koc.reader-semantics.v6'&&overlay.size===0;
  const rows=manifest.collections.filter(row=>kocCollection.test(row.collectionId));
  const documentLabels=new Map(),collectionLabels=new Map(),blockLabels=new Map(),aliases=new Map();
  for(const row of rows){
    const {payload}=await loadNativeCollection(root,row,overlay);
    const targetsByBlock=new Map(row.identityAnchors.map(target=>[target.blockId,target]));
    for(const {document,surface} of payload.units){
      const primary=cleanLabel(document.title);
      const namedHeading=unlabelled.test(primary)?document.blocks.filter(block=>/^h[23]$/.test(block.type))
        .map(block=>cleanLabel(plain(labelField(block))))
        .find(label=>label&&!unlabelled.test(label)):null;
      const title=namedHeading??primary;
      documentLabels.set(document.id,title);
      if(surface==='library')collectionLabels.set(row.collectionId,title);
      const documentTarget={documentId:document.id,blockId:document.blocks[0].id,surface,collectionId:row.collectionId,label:title};
      addAlias(aliases,document.id,documentTarget);
      if(/^[CM]\d{2}-U\d+$/i.test(document.knowledge.unit))addAlias(aliases,document.knowledge.unit,documentTarget);
      for(const block of walk(document.blocks)){
        if(!targetsByBlock.has(block.id)||block.type==='code')continue;
        const label=cleanLabel(plain(labelField(block))).slice(0,350);
        if(label)blockLabels.set(targetKey(document.id,block.id),unlabelled.test(label)?title:label);
      }
    }
    for(const target of row.identityAnchors){
      // Match complete source aliases. Recognizing a substring is insufficient to bind a section.
      if(!/^[LMIP]\d+-section-\d+$/i.test(target.alias)&&!qaEntry.test(target.alias))continue;
      addAlias(aliases,target.alias,{...target,collectionId:row.collectionId,
        label:blockLabels.get(targetKey(target.documentId,target.blockId))??documentLabels.get(target.documentId)});
    }
  }
  const hrefFor=(target,documentId)=>target.documentId===documentId?'#block-'+encodeURIComponent(target.blockId):
    '/?surface='+target.surface+'&amp;sourceDocumentId='+encodeURIComponent(target.documentId)+'#block-'+encodeURIComponent(target.blockId);
  const resolve=(alias,collectionId)=>{
    const choices=[...(aliases.get(alias.toLowerCase())?.values()??[])];
    const local=choices.filter(choice=>choice.collectionId===collectionId);
    if(local.length===1)return local[0];
    if(!local.length&&choices.length===1)return choices[0];
    return null;
  };
  const report={policy:kocReaderPolicy,collections:0,titles:0,visibleFields:0,linksRelabeled:0,linkedAliases:0,custodyFields:0,unresolved:[],provenanceOnlyReferences:0};
  for(const row of rows){
    const {payload}=await loadNativeCollection(root,row,overlay);
    const pending=overlay.has(row.file),previousContentDigests={...row.previousContentDigests};
    let collectionChanged=false;
    for(const {document,surface} of payload.units){
      let oldDigest=null;
      const remember=()=>{oldDigest??=nativeKnowledgeContentDigest(document);};
      const seenCustody=[...document.knowledge.readerCustody??[]];
      const title=documentLabels.get(document.id);
      if(!repairV6Only&&title!==document.title){remember();seenCustody.push({field:'title',value:document.title});document.title=title;report.titles++;}
      const collectionTitle=repairV6Only?(document.knowledge.collectionTitle||collectionLabels.get(row.collectionId)):collectionLabels.get(row.collectionId);
      const tags=[...new Set([...document.tags.filter(tag=>!kocCollection.test(tag)&&!['CEP','ENGLISH'].includes(tag)),collectionTitle].filter(Boolean))];
      if(JSON.stringify(tags)!==JSON.stringify(document.tags)){remember();document.tags=tags;}
      if(!repairV6Only&&document.knowledge.collectionTitle!==collectionTitle){remember();document.knowledge.collectionTitle=collectionTitle;}
      const alreadyInCustody=new Set(seenCustody.map(item=>JSON.stringify([item.blockId,item.field,item.value])));
      const retain=(block,field,value)=>{
        const key=JSON.stringify([block.id,field,value]);
        if(alreadyInCustody.has(key))return;
        remember();alreadyInCustody.add(key);seenCustody.push({blockId:block.id,field,value});report.custodyFields++;
      };
      const sourceTableFields=new Set();
      for(const block of walk(document.blocks)){
        if(block.type!=='table'||!block.table?.rows.length)continue;
        const header=block.table.headerRows?.[0]??block.table.rows[0].id;
        const columns=(block.children??[]).filter(cell=>cell.cell?.rowId===header).map(cell=>({
          id:cell.cell.columnId,label:[...walk([cell])].map(part=>plain(labelField(part))).join(' ').trim()
        }));
        if(!columns.some(column=>custodyColumn.test(column.label)))continue;
        const custodyColumns=new Set(columns.filter(column=>custodyColumn.test(column.label)||provenanceDigest.test(column.label)).map(column=>column.id));
        for(const cell of block.children??[])if(custodyColumns.has(cell.cell?.columnId)){
          for(const part of walk([cell]))if(part.type!=='code')sourceTableFields.add(part.id);
        }
      }
      const transformText=(value,block,field,{markup=false,withinLink=false}={})=>{
        let result=value;
        result=result.replace(structuredCode,(literal,offset,text)=>{
          const target=resolve(literal.replace('.U','-U'),row.collectionId);
          const rest=text.slice(offset+literal.length);
          if(!target?.label){
            if(report.unresolved.length<100)report.unresolved.push({collectionId:row.collectionId,documentId:document.id,blockId:block.id,field,alias:literal});
            return literal;
          }
          if(/^\s*[:–—-]\s*\S/.test(rest)&&offset===0)return '';
          if(!markup||withinLink)return markup?escape(target.label):target.label;
          report.linkedAliases++;
          return '<a href="'+hrefFor(target,document.id)+'">'+escape(target.label)+'</a>';
        });
        return result;
      };
      for(const block of walk(document.blocks)){
        if(block.type==='code')continue;
        for(const field of ['html','titleHtml','title','caption','alt']){
          const original=block[field];
          if(typeof original!=='string'||!original)continue;
          const markup=field==='html'||field==='titleHtml';
          if(repairV6Only){
            if(!markup)continue;
            const corrected=original.replace(/(<a\b[^>]*\bhref="([^"]+)"[^>]*>)([\s\S]*?)(<\/a>)/gi,(all,open,href,label,close)=>{
              const displayed=plain(label).trim();
              const reference=structuredQualifiedReference(plain(href))??(structuredLocalAnchorId(plain(href))?{documentId:document.id,blockId:structuredLocalAnchorId(plain(href))}:null);
              const visible=withoutNativeCollectionPrefix(displayed,reference);
              if(visible===displayed)return all;
              report.linksRelabeled++;
              return open+(label.includes(displayed)?label.replace(displayed,()=>escape(visible)):escape(visible))+close;
            });
            if(corrected!==original){remember();block[field]=corrected;report.visibleFields++;}
            continue;
          }
          const text=markup?plain(original):original;
          const links=/<a\s/i.test(original);
          const standaloneCustody=/^(?:scientific owner\s*:\s*[A-Z_]+|canonical knowledge binding\s*|logical document\s+[A-Za-z0-9_-]{24,}\s*;\s*QA\s+[A-Za-z0-9_-]{24,}\.?)$/i.test(text.trim());
          const operationsOnly=!links&&(sourceTableFields.has(block.id)||standaloneCustody||custodyLabel.test(text)&&
            /^(?:scientific provenance and retrieval|canonical knowledge binding|owning QA|logical document|bound source SHA-256|matched document SHA-256|QA SHA-256|retrieval key|ingestion key|source locator)/i.test(text)&&
            (/\b[A-Za-z0-9_-]{24,}\b/.test(text)||/^scientific provenance and retrieval\s*$/i.test(text)));
          let result=original;
          if(operationsOnly){
            retain(block,field,original);
            result='';
          }else if(markup){
            const heading=/^h[23]$/.test(block.type);
            const linked=result.replace(/(<a\b[^>]*\bhref="([^"]+)"[^>]*>)((?:(?!<\/a>)[\s\S])*?)<\/a>((?:\s*[/–—-]\s*U\d{2,3}\b)+)/gi,
              (all,open,href,label,units)=>{
                const ref=structuredQualifiedReference(plain(href));
                const home=/^koc-([cm]\d{2})-/i.exec(ref?.documentId??'');
                if(!home)return all;
                const targets=units.match(/U\d{2,3}/gi)?.map(unit=>resolve(home[1]+'-'+unit,home[1].toUpperCase()))??[];
                if(!targets.length||targets.some(target=>!target))return all;
                retain(block,field,all);report.linkedAliases++;
                const links=targets.map(target=>'<a href="'+hrefFor(target,document.id)+'">'+escape(target.label)+'</a>');
                if(!ref.documentId.endsWith('-index'))links.unshift(open+label+'</a>');
                return links.join(' / ');
              }).replace(/(<a\b[^>]*\bhref="([^"]+)"[^>]*>(?:(?!<\/a>)[\s\S])*?<\/a>)(\s+through\s+)(U\d{2,3})\b/gi,
                (all,anchor,href,separator,unit)=>{
                  const ref=structuredQualifiedReference(plain(href));
                  const home=/^koc-([cm]\d{2})-/i.exec(ref?.documentId??'');
                  const target=home&&resolve(home[1]+'-'+unit,home[1].toUpperCase());
                  if(!target)return all;
                  retain(block,field,all);report.linkedAliases++;
                  return anchor+separator+'<a href="'+hrefFor(target,document.id)+'">'+escape(target.label)+'</a>';
                }).replace(/<a>([\s\S]*?)<\/a>/gi,(all,label)=>{
                const visible=plain(label).trim(),clean=cleanLabel(visible);
                if(clean===visible)return all;
                retain(block,field,all);
                return label.includes(visible)?label.replace(visible,()=>escape(clean)):escape(clean);
              }).replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi,(all,body)=>{
              const literal=plain(body).trim();
              if(!/^L\d+-section-\d+$/i.test(literal)&&!qaEntry.test(literal))return all;
              const target=resolve(literal,row.collectionId);
              retain(block,field,all);
              if(target){report.linkedAliases++;return '<a href="'+hrefFor(target,document.id)+'">'+escape(target.label)+'</a>';}
              if(qaEntry.test(literal)){
                report.provenanceOnlyReferences++;
                return escape(literal.replace(/^k\d{2}-/,'').replaceAll('-',' '));
              }
              return all;
            }).replace(/(<a\b[^>]*\bhref="([^"]+)"[^>]*>)([\s\S]*?)(<\/a>)/gi,(all,open,href,label,close)=>{
              const displayed=plain(label).trim();
              const reference=structuredQualifiedReference(plain(href))??(structuredLocalAnchorId(plain(href))?{documentId:document.id,blockId:structuredLocalAnchorId(plain(href))}:null);
              if(!reference)return all;
              let visible=cleanLabel(displayed);
              visible=withoutNativeCollectionPrefix(visible,reference);
              visible=visible.replace(/(?:\s+(?:in|from|see)\s+|\s*\()(?:[CM]\d{2}[-.]U\d{1,3}|L\d+-section-\d+|U\d{2,3})\)?$/i,'');
              if(unlabelled.test(visible)||/^Source reference$/i.test(visible)){
                visible=blockLabels.get(targetKey(reference.documentId,reference.blockId))??documentLabels.get(reference.documentId)??visible;
              }
              if(visible===displayed)return all;
              report.linksRelabeled++;
              return open+(label.includes(displayed)?label.replace(displayed,()=>escape(visible)):escape(visible))+close;
            });
            let protectedDepth=0,linkDepth=0,first=true;
            const contextual=sourceContext.test(text)||/^\s*[CM]\d{2}(?:\s*[/–—]\s*[CM]\d{2})?\s*[:–—-]/.test(text);
            result=linked.match(htmlToken)?.map(token=>{
              if(token.startsWith('<')){
                if(/^<(?:code|pre)\b|^<span\b[^>]*\bdata-cep-math=/.test(token))protectedDepth++;
                if(/^<\/(?:code|pre|span)\b/.test(token)&&protectedDepth)protectedDepth--;
                if(/^<a\b/.test(token))linkDepth++;
                if(/^<\/a\b/.test(token))linkDepth--;
                return token;
              }
              if(protectedDepth||linkDepth)return token;
              let value=token;
              if(first&&heading){
                const label=cleanLabel(plain(token));
                value=unlabelled.test(label)?escape(documentLabels.get(document.id)):value.replace(frontDesignator,'');
              }
              if(token.trim())first=false;
              if(heading)value=value.replace(tailDesignator,'');
              value=value.replace(/\[([^\]]+)\]\(#(L\d+-section-\d+)\)/gi,(literal,label,alias)=>{
                const target=resolve(alias,row.collectionId);
                if(!target)return literal;
                report.linkedAliases++;
                return '<a href="'+hrefFor(target,document.id)+'">'+label+'</a>';
              });
              if(!value.includes('<a '))value=transformText(value,block,field,{markup:true});
              if(!value.includes('<a '))value=value.replace(unitLocator,(literal,offset,whole)=>{
                const target=resolve(row.collectionId+'-'+literal,row.collectionId);
                if(!target||/\b(?:connector|register|component|hardware pin|voltage|unit number)\b/i.test(whole.slice(Math.max(0,offset-24),offset+26)))return literal;
                if(typeof target.label!=='string')return literal;
                report.linkedAliases++;
                return '<a href="'+hrefFor(target,document.id)+'">'+escape(target.label)+'</a>';
              });
              if(!value.includes('<a '))value=value.replace(bareSource,(literal,offset,whole)=>{
                const before=whole.slice(Math.max(0,offset-28),offset),after=whole.slice(offset+literal.length,offset+30);
                const cStandard=/^C(?:11|17|23)$/.test(literal);
                const likelyCitation=!cStandard||contextual||heading||surface==='library'&&text.trim()===literal||/\b(?:in|see|use|from|per|cf\.?|reference)\s*$/i.test(before)||
                  /[(（]\s*$/.test(before)&&/^\s*[)）]/.test(after)||
                  /^(?: applies| explains| develops| covers| describes| addresses| treats| provides| establishes| owns| governs)\b/i.test(after)||
                  /[:/–—-]\s*$/.test(before)||/^\s*[:/–—-]/.test(after);
                if(!likelyCitation||/\b(?:ISO|ANSI|language|standard|dialect|compiler|C90|C99|isotope|register|capacitor)\b/i.test(before+after))return literal;
                const target={documentId:'koc-'+literal.toLowerCase()+'-index',surface:'library'};
                const label=collectionLabels.get(literal);
                if(!label)return literal;
                if(/^\s*[:–—]/.test(after)&&!before.trim())return escape(label);
                return '<a href="/?surface=library&amp;sourceDocumentId='+target.documentId+'">'+escape(label)+'</a>';
              });
              if(!value.includes('<a '))value=value.replace(/\(K\d{2}\)|\bK\d{2}\b/g,(literal,offset,whole)=>{
                if(/\b(?:register|voltage|hardware pin|relay|calibration)\b/i.test(whole.slice(Math.max(0,offset-24),offset+26)))return literal;
                if(literal.startsWith('(')){retain(block,field,literal);return '';}
                const label=historicalHomes.get(literal);
                if(label){retain(block,field,literal);return escape(label);}
                if(/^\s+(?:owns?|governs?|applies?|reviews?|tests?)\b/i.test(whole.slice(offset+literal.length))){
                  retain(block,field,literal);report.provenanceOnlyReferences++;
                  return 'The relevant specialist treatment';
                }
                if((!offset||/\s$/.test(whole.slice(0,offset)))&&/^\s+(?:professional ethics|authorized testing|application authorization|business assurance)\b/i.test(whole.slice(offset+literal.length))){
                  retain(block,field,literal);
                  return '';
                }
                retain(block,field,literal);report.provenanceOnlyReferences++;
                const rest=whole.slice(offset+literal.length);
                return /^\s*(?:[:—–-]|$)/.test(rest)?'Source treatment':'the cited specialist treatment';
              });
              value=value.replace(/Canonical retrieval by question(?:\s*\(exact QA entry IDs\))?/gi,part=>{retain(block,field,part);return 'Related questions';});
              return value.replace(sourceStorage,()=>{retain(block,field,original);return 'Source provenance';});
            }).join('')??linked;
          }else result=transformText(cleanLabel(original),block,field);
          if(result!==original){remember();block[field]=result;report.visibleFields++;}
        }
        if(!repairV6Only&&typeof block.table?.caption==='string'){
          const caption=transformText(cleanLabel(block.table.caption),block,'table.caption');
          if(caption!==block.table.caption){remember();block.table.caption=caption;report.visibleFields++;}
        }
      }
      if(!oldDigest)continue;
      if(seenCustody.length)document.knowledge.readerCustody=seenCustody;
      document.revision='koc-'+sha256(JSON.stringify({...document,revision:''})).slice(0,32);
      const retained=previousContentDigests[document.id]??[];
      previousContentDigests[document.id]=[...new Set([oldDigest,...retained])];
      collectionChanged=true;
    }
    if(!collectionChanged)continue;
    const bytes=Buffer.from(JSON.stringify(payload)+'\n');
    overlay.set(row.file,bytes);
    Object.assign(row,{sha256:sha256(bytes),previousContentDigests});
    report.collections++;
  }
  return report;
}
