import {createHash} from 'node:crypto';
const digest=text=>createHash('sha256').update(text).digest('hex');
const normalized=text=>String(text??'').replace(/\s+/gu,' ').trim();
export const draftSearchRevision=row=>JSON.stringify([row.base_revision_id,Number(row.working_revision),row.content_sha256]);
export const structuredBlockSearchText=block=>normalized([block.title??'',String(block.html??'').replace(/<[^>]*>/g,' '),block.codeText??'',block.image?.alt??'',block.image?.caption??'',block.table?.caption??''].join(' '));
function* structuredSearchEntries(document){
  yield {key:'["document"]',block:null};
  const used=new Set(),stack=[{blocks:document.blocks||[],index:0,parentIndex:null}];
  while(stack.length){
    const frame=stack[stack.length-1];
    if(frame.index>=frame.blocks.length){stack.pop();continue;}
    const index=frame.index++,block=frame.blocks[index];
    const key=JSON.stringify(block.id?['block',block.id]:['path',...stack.slice(1).map(parent=>parent.parentIndex),index]);
    if(used.has(key))throw Object.assign(Error('SEARCH_BLOCK_IDENTITY_DUPLICATE'),{code:'SEARCH_BLOCK_IDENTITY_DUPLICATE'});used.add(key);
    yield {key,block};
    if(block.children?.length)stack.push({blocks:block.children,index:0,parentIndex:index});
  }
}
export function* structuredSearchFragments(document,overrides=null){
  for(const {key,block} of structuredSearchEntries(document))
    yield {key,text:block?structuredBlockSearchText(overrides?.get(block.id)??block):normalized(document.title)};
}

export function structuredSearchOrder(document){
  const order=new Map();
  for(const {key} of structuredSearchEntries(document))order.set(key,order.size);
  return order;
}

function retainedOrder(entries){
  const tails=[],links=new Int32Array(entries.length).fill(-1);
  for(let index=0;index<entries.length;index++){
    const order=entries[index].previous;
    if(order===undefined)continue;
    let left=0,right=tails.length;
    while(left<right){
      const middle=(left+right)>>>1;
      if(entries[tails[middle]].previous<order)left=middle+1;else right=middle;
    }
    if(left)links[index]=tails[left-1];
    tails[left]=index;
  }
  const retained=new Set();
  for(let index=tails.at(-1)??-1;index!==-1;index=links[index])retained.add(index);
  return retained;
}

export function prepareStructuredSearchDelta(document,prior,changes){
  const originalCount=prior.size,entries=[],updates=new Map();
  let inserted=0;
  for(const {key,block} of structuredSearchEntries(document)){
    const previous=prior.get(key);
    if(previous===undefined&&++inserted>2048)return null;
    prior.delete(key);
    if(previous!==undefined&&changes.has(block?.id))updates.set(block.id,structuredBlockSearchText(block));
    entries.push({key,block,previous});
  }
  const retained=retainedOrder(entries);
  if(entries.length-retained.size+prior.size>2048)return null;
  const runs=[];
  for(let index=0;index<entries.length;index++){
    if(retained.has(index))continue;
    const left=entries[index-1]?.key??null,items=[];
    while(index<entries.length&&!retained.has(index)){
      const {key,block,previous}=entries[index++];
      if(previous!==undefined)items.push({key});
      else{
        const text=block?structuredBlockSearchText(block):normalized(document.title);
        items.push({key,text,hash:digest(text)});
      }
    }
    runs.push({left,right:entries[index]?.key??null,items});
  }
  return {originalCount,fragmentCount:entries.length,runs,removals:[...prior.keys()],updates};
}

function ranksBetween(left,right,count){
  const step=left===null||right===null?1024:(right-left)/(count+1);
  const start=left??(right===null?-step:right-step*(count+1));
  const ranks=Array.from({length:count},(_,index)=>start+step*(index+1));
  if(ranks.some((rank,index)=>!Number.isFinite(rank)||Math.abs(rank)>=Number.MAX_SAFE_INTEGER||
    rank<=(index?ranks[index-1]:start)||right!==null&&rank>=right))return null;
  return ranks;
}

export function prepareStructuredSearch(document){
  const fragments=[],manifest=createHash('sha256');
  for(const fragment of structuredSearchFragments(document)){
    const hash=digest(fragment.text);
    manifest.update(JSON.stringify([fragment.key,hash,fragments.length]));
    fragments.push({...fragment,hash});
  }
  return {fragments,manifest:manifest.digest('hex')};
}

// One derived index shared by the canonical structured and Notes providers.
// A head becomes visible only in the transaction that indexes its exact snapshot.
export class StructuredSearchIndex{
  constructor(db){this.db=db;}
  // Sparse draft heads describe the physical override rows, NOT a complete
  // duplicate of the committed manifest. A separate versioned record binds
  // the effective draft to its exact committed base and working generation.
  head(documentId,scope){
    const head=this.db.prepare('SELECT * FROM structured_fragment_heads WHERE document_id=? AND scope=?').get(documentId,scope);
    if(!head||scope!=='draft')return head;
    const overlay=this.db.prepare('SELECT * FROM structured_fragment_draft_overlays WHERE document_id=?').get(documentId);
    if(!overlay)return head;
    const base=this.db.prepare("SELECT h.* FROM structured_fragment_heads h JOIN structured_documents d ON d.document_id=h.document_id AND d.current_revision_id=h.revision_id WHERE h.document_id=? AND h.scope='committed'").get(documentId);
    if(!base||base.revision_id!==overlay.base_revision_id||base.manifest_sha256!==overlay.base_manifest_sha256||head.revision_id!==overlay.draft_revision_id||Number(base.fragment_count)!==Number(overlay.effective_fragment_count))return undefined;
    return {...head,projectionKind:'BASE_PLUS_CONTENT_OVERRIDES_V1',effectiveFragmentCount:Number(overlay.effective_fragment_count),baseRevisionId:overlay.base_revision_id};
  }
  replaceDraftOverlay(document,baseRevision,revision,updates){
    const base=this.head(document.id,'committed');
    if(!base||base.revision_id!==baseRevision||!Number.isSafeInteger(Number(base.fragment_count))||Number(base.fragment_count)<1)return null;
    const current=this.db.prepare('SELECT current_revision_id FROM structured_documents WHERE document_id=?').get(document.id);
    if(current?.current_revision_id!==baseRevision)return null;
    // Validate every supplied target before any mutation. updates is the entire
    // current base-relative content patch, not a diff from the prior draft.
    const find=this.db.prepare("SELECT p.content_sha256 FROM structured_fragment_rows p JOIN structured_fragment_fts f ON f.rowid=p.fts_rowid AND f.document_id=p.document_id AND f.scope=p.scope AND f.fragment_key=p.fragment_key WHERE p.document_id=? AND p.scope='committed' AND p.fragment_key=?");
    const fragments=[];
    for(const [id,block] of updates){
      const key=JSON.stringify(['block',id]),prior=find.get(document.id,key);
      if(!prior||!block||block.id!==id)return null;
      const text=structuredBlockSearchText(block);
      if(digest(text)!==prior.content_sha256)fragments.push({key,text});
    }
    // Caller owns the transaction containing the draft row. A legacy complete
    // draft can be replaced losslessly; unchanged and reverted keys inherit.
    // Earlier versions retained a full draft projection after its draft was
    // retired. Reclaim that obsolete projection in two set-based deletes
    // before building overrides; never hydrate its entire manifest in JS.
    const older=this.db.prepare("SELECT h.fragment_count FROM structured_fragment_heads h LEFT JOIN structured_fragment_draft_overlays o USING(document_id) WHERE h.document_id=? AND h.scope='draft' AND o.document_id IS NULL").get(document.id);
    if(older)this.clear(document.id,'draft');
    const stats=this.replace(document.id,'draft',revision,fragments,document.title??'');
    this.db.prepare(`INSERT INTO structured_fragment_draft_overlays(document_id,base_revision_id,base_manifest_sha256,draft_revision_id,effective_fragment_count)
      VALUES(?,?,?,?,?) ON CONFLICT(document_id) DO UPDATE SET base_revision_id=excluded.base_revision_id,base_manifest_sha256=excluded.base_manifest_sha256,draft_revision_id=excluded.draft_revision_id,effective_fragment_count=excluded.effective_fragment_count`).run(document.id,baseRevision,base.manifest_sha256,revision,Number(base.fragment_count));
    return {...stats,fragments:Number(base.fragment_count),physicalOverrideFragments:stats.fragments,projectionKind:'BASE_PLUS_CONTENT_OVERRIDES_V1'};
  }
  replace(documentId,scope,revision,fragments,title='',preparedManifest=null){
    const old=new Map(this.db.prepare('SELECT fragment_key,fts_rowid,content_sha256,sequence FROM structured_fragment_rows WHERE document_id=? AND scope=?').all(documentId,scope).map(row=>[row.fragment_key,row]));
    const stats={fragments:0,changed:0,removed:0,indexedBytes:0},manifest=preparedManifest?null:createHash('sha256');
    const insert=this.db.prepare('INSERT INTO structured_fragment_fts(document_id,scope,fragment_key,content_text) VALUES(?,?,?,?)');
    const update=this.db.prepare('UPDATE structured_fragment_fts SET content_text=? WHERE rowid=?');
    const mapping=this.db.prepare('INSERT INTO structured_fragment_rows(document_id,scope,fragment_key,fts_rowid,content_sha256,sequence) VALUES(?,?,?,?,?,?) ON CONFLICT(document_id,scope,fragment_key) DO UPDATE SET fts_rowid=excluded.fts_rowid,content_sha256=excluded.content_sha256,sequence=excluded.sequence');
    for(const {key,text,hash=digest(text)} of fragments){
      const prior=old.get(key),sequence=stats.fragments++;
      manifest?.update(JSON.stringify([key,hash,sequence]));
      let rowid=prior?.fts_rowid;
      if(!prior||prior.content_sha256!==hash){
        if(prior){if(Number(update.run(text,rowid).changes)!==1)throw Error('SEARCH_FRAGMENT_ROW_MISSING');}
        else rowid=Number(insert.run(documentId,scope,key,text).lastInsertRowid);
        stats.changed++;stats.indexedBytes+=Buffer.byteLength(text);
      }
      if(!prior||prior.content_sha256!==hash||prior.sequence!==sequence)mapping.run(documentId,scope,key,rowid,hash,sequence);
      old.delete(key);
    }
    for(const prior of old.values()){
      this.db.prepare('DELETE FROM structured_fragment_fts WHERE rowid=?').run(prior.fts_rowid);
      this.db.prepare('DELETE FROM structured_fragment_rows WHERE document_id=? AND scope=? AND fragment_key=?').run(documentId,scope,prior.fragment_key);stats.removed++;
    }
    this.db.prepare('INSERT INTO structured_fragment_heads VALUES(?,?,?,?,?,?) ON CONFLICT(document_id,scope) DO UPDATE SET revision_id=excluded.revision_id,fragment_count=excluded.fragment_count,manifest_sha256=excluded.manifest_sha256,title=excluded.title').run(documentId,scope,String(revision),stats.fragments,preparedManifest??manifest.digest('hex'),String(title));
    if(scope==='draft')this.db.prepare('DELETE FROM structured_fragment_draft_overlays WHERE document_id=?').run(documentId);
    return stats;
  }
  replaceDocument(document,scope,revision){return this.replace(document.id,scope,revision,structuredSearchFragments(document),document.title??'');}
  #knownContentTargets(document,scope,head,changes){
    const find=this.db.prepare('SELECT fragment_key,fts_rowid,content_sha256,sequence FROM structured_fragment_rows WHERE document_id=? AND scope=? AND fragment_key=?');
    const targets=[];
    for(const [id,block] of changes){
      const row=find.get(document.id,scope,JSON.stringify(['block',id]));
      if(!row)return null;
      targets.push({row,text:typeof block==='string'?block:structuredBlockSearchText(block)});
    }
    if(head.title!==String(document.title??'')){
      const row=find.get(document.id,scope,'["document"]');
      if(!row)return null;
      targets.push({row,text:normalized(document.title)});
    }
    return targets;
  }
  #updateContentTargets(documentId,scope,targets,stats){
    const delta=[],update=this.db.prepare('UPDATE structured_fragment_fts SET content_text=? WHERE rowid=?');
    const mapping=this.db.prepare('UPDATE structured_fragment_rows SET content_sha256=? WHERE document_id=? AND scope=? AND fragment_key=?');
    for(const {row,text} of targets){
      const hash=digest(text);
      if(hash!==row.content_sha256){
        if(Number(update.run(text,row.fts_rowid).changes)!==1)throw Error('SEARCH_FRAGMENT_ROW_MISSING');
        mapping.run(hash,documentId,scope,row.fragment_key);
        stats.changed++;stats.indexedBytes+=Buffer.byteLength(text);
        delta.push([row.sequence,row.fragment_key,row.content_sha256,hash]);
      }
    }
    return delta.sort((left,right)=>left[0]-right[0]);
  }
  updateKnownContent(document,scope,previous,revision,changes){
    const head=this.head(document.id,scope);
    if(head?.revision_id!==previous||head.projectionKind==='BASE_PLUS_CONTENT_OVERRIDES_V1')return null;
    const targets=this.#knownContentTargets(document,scope,head,changes);
    if(!targets)return null;
    const stats={fragments:Number(head.fragment_count),changed:0,removed:0,indexedBytes:0};
    const delta=this.#updateContentTargets(document.id,scope,targets,stats);
    const hash=delta.length?'delta-v1:'+digest(JSON.stringify([
      head.manifest_sha256,document.id,scope,previous,revision,delta
    ])):head.manifest_sha256;
    this.db.prepare('UPDATE structured_fragment_heads SET revision_id=?,manifest_sha256=?,title=? WHERE document_id=? AND scope=?').run(revision,hash,String(document.title??''),document.id,scope);
    return stats;
  }
  updateKnownStructure(document,previous,revision,plan){
    const id=document.id,scope='committed',head=this.head(id,scope);
    if(head?.revision_id!==previous||Number(head.fragment_count)!==plan.originalCount)return null;
    const targets=this.#knownContentTargets(document,scope,head,plan.updates);
    if(!targets)return null;
    const find=this.db.prepare('SELECT fts_rowid,content_sha256,sequence FROM structured_fragment_rows WHERE document_id=? AND scope=? AND fragment_key=?');
    const read=key=>find.get(id,scope,key);
    const removed=[];
    for(const key of plan.removals){
      const row=read(key);
      if(!row)return null;
      removed.push({key,row});
    }
    const positioned=[];
    for(const {left,right,items} of plan.runs){
      const start=left===null?null:read(left)?.sequence,end=right===null?null:read(right)?.sequence;
      if(start===undefined||end===undefined)return null;
      const ranks=ranksBetween(start,end,items.length);
      if(!ranks)return null;
      for(const [index,item] of items.entries()){
        const existing=item.hash===undefined;
        if(existing!==!!read(item.key))return null;
        positioned.push({...item,rank:ranks[index],existing});
      }
    }
    const stats={fragments:plan.fragmentCount,changed:0,removed:removed.length,indexedBytes:0,relocated:0,projectionKind:'TYPED_TREE_EDIT_DELTA'};
    const textDelta=this.#updateContentTargets(id,scope,targets,stats);
    const deleteText=this.db.prepare('DELETE FROM structured_fragment_fts WHERE rowid=?');
    const deleteMapping=this.db.prepare('DELETE FROM structured_fragment_rows WHERE document_id=? AND scope=? AND fragment_key=?');
    for(const {key,row} of removed){deleteText.run(row.fts_rowid);deleteMapping.run(id,scope,key);}
    const relocate=this.db.prepare('UPDATE structured_fragment_rows SET sequence=? WHERE document_id=? AND scope=? AND fragment_key=?');
    const insertText=this.db.prepare('INSERT INTO structured_fragment_fts(document_id,scope,fragment_key,content_text) VALUES(?,?,?,?)');
    const insertMapping=this.db.prepare('INSERT INTO structured_fragment_rows(document_id,scope,fragment_key,fts_rowid,content_sha256,sequence) VALUES(?,?,?,?,?,?)');
    for(const {key,text,hash,rank,existing} of positioned){
      if(existing){
        relocate.run(rank,id,scope,key);stats.relocated++;
      }else{
        const rowid=insertText.run(id,scope,key,text).lastInsertRowid;
        insertMapping.run(id,scope,key,rowid,hash,rank);
        stats.changed++;stats.indexedBytes+=Buffer.byteLength(text);
      }
    }
    const title=String(document.title??'');
    const manifest='delta-v2:'+digest(JSON.stringify([head.manifest_sha256,id,previous,revision,title,textDelta,
      removed.map(({key,row})=>[key,row.sequence,row.content_sha256]),
      positioned.map(({key,hash,rank})=>[key,hash??null,rank])]));
    this.db.prepare('UPDATE structured_fragment_heads SET revision_id=?,fragment_count=?,manifest_sha256=?,title=? WHERE document_id=? AND scope=?')
      .run(revision,stats.fragments,manifest,title,id,scope);
    return stats;
  }
  clear(documentId,scope=null){
    if(!scope||scope==='draft')this.db.prepare('DELETE FROM structured_fragment_draft_overlays WHERE document_id=?').run(documentId);
    const where=' WHERE document_id=?'+(scope?' AND scope=?':''),params=scope?[documentId,scope]:[documentId];
    this.db.prepare('DELETE FROM structured_fragment_fts WHERE rowid IN(SELECT fts_rowid FROM structured_fragment_rows'+where+')').run(...params);
    for(const table of ['structured_fragment_rows','structured_fragment_heads'])this.db.prepare('DELETE FROM '+table+where).run(...params);
  }
  draftTermHits(word){
    const match='"'+word.replace(/"/g,'""')+'"';
    // Use one effective body per draft. A changed key masks its committed
    // text even when the replacement has no searchable terms. Do not combine
    // terms from a stale base or a different working generation.
    const rows=this.db.prepare(`WITH active_drafts AS MATERIALIZED (${this.activeDraftQuery()}), hits AS MATERIALIZED (
      SELECT p.document_id,a.revision_id,a.working_revision,p.fts_rowid AS hit_rowid,bm25(structured_fragment_fts) AS score
      FROM structured_fragment_fts f JOIN structured_fragment_rows p ON p.fts_rowid=f.rowid
      JOIN active_drafts a ON a.document_id=p.document_id
      WHERE structured_fragment_fts MATCH ? AND (p.scope='draft' OR (a.sparse=1 AND p.scope='committed' AND NOT EXISTS(
        SELECT 1 FROM structured_fragment_rows mask WHERE mask.document_id=p.document_id AND mask.scope='draft' AND mask.fragment_key=p.fragment_key)))
    ), best AS (
      SELECT *,row_number() OVER(PARTITION BY document_id ORDER BY score,hit_rowid) AS picked FROM hits
    ) SELECT document_id,revision_id,working_revision,hit_rowid,score FROM best WHERE picked=1`).all(match);
    return rows.map(({hit_rowid,...row})=>({...row,_snippet:{table:'structured_fragment_fts',column:3,rowid:hit_rowid,match}}));
  }
  activeDraftQuery(){
    return `SELECT w.document_id,d.current_revision_id AS revision_id,w.working_revision,o.document_id IS NOT NULL AS sparse
      FROM structured_working_drafts w JOIN structured_documents d ON d.document_id=w.document_id AND w.base_revision_id=d.current_revision_id
      JOIN structured_fragment_heads h ON h.document_id=w.document_id AND h.scope='draft' AND h.revision_id=json_array(w.base_revision_id,w.working_revision,w.content_sha256)
      LEFT JOIN structured_fragment_draft_overlays o ON o.document_id=w.document_id
      LEFT JOIN structured_fragment_heads base ON base.document_id=w.document_id AND base.scope='committed'
      WHERE w.dirty=1 AND (o.document_id IS NULL OR (o.base_revision_id=d.current_revision_id AND o.draft_revision_id=h.revision_id AND base.revision_id=o.base_revision_id AND base.manifest_sha256=o.base_manifest_sha256 AND base.fragment_count=o.effective_fragment_count))
    `;
  }
  termHits(word,scope){
    if(scope==='draft')return this.draftTermHits(word);
    const match='"'+word.replace(/"/g,'""')+'"';
    const rows=this.db.prepare(`WITH hits AS MATERIALIZED (SELECT p.document_id,d.current_revision_id AS revision_id,p.fts_rowid AS hit_rowid,bm25(structured_fragment_fts) AS score
      FROM structured_fragment_fts f JOIN structured_fragment_rows p ON p.fts_rowid=f.rowid
      JOIN structured_fragment_heads h ON h.document_id=p.document_id AND h.scope=p.scope
      JOIN structured_documents d ON d.document_id=p.document_id
      WHERE structured_fragment_fts MATCH ? AND p.scope=? AND
      ((p.scope='committed' AND h.revision_id=d.current_revision_id) OR p.scope='metadata' OR
      (p.scope='draft' AND EXISTS(SELECT 1 FROM structured_working_drafts w WHERE w.document_id=d.document_id AND w.dirty=1 AND w.base_revision_id=d.current_revision_id AND h.revision_id=json_array(w.base_revision_id,w.working_revision,w.content_sha256)))))
      SELECT document_id,revision_id,hit_rowid,min(score) AS score FROM hits GROUP BY document_id`).all(match,scope);
    return rows.map(({hit_rowid,...row})=>({...row,_snippet:{table:'structured_fragment_fts',column:3,rowid:hit_rowid,match}}));
  }
  legacyTermHits(word){const match='"'+word.replace(/"/g,'""')+'"';return this.db.prepare(`SELECT p.document_id,d.current_revision_id AS revision_id,p.fts_rowid AS hit_rowid,bm25(structured_fts) AS score FROM structured_fts f
    JOIN structured_search_rowids p ON p.fts_rowid=f.rowid
    JOIN structured_fts_content stored ON stored.id=p.fts_rowid AND stored.c0=p.document_id
    JOIN structured_documents d ON d.document_id=p.document_id AND d.current_revision_id=stored.c1
    WHERE structured_fts MATCH ? AND NOT EXISTS(SELECT 1 FROM structured_fragment_heads h WHERE h.document_id=d.document_id AND h.scope='committed' AND h.revision_id=d.current_revision_id)`).all(match).map(({hit_rowid,...row})=>({...row,_snippet:{table:'structured_fts',column:2,rowid:hit_rowid,match}}));}
  present(rows,{includeSnippets=true}={}){return rows.map(({_snippet,...row})=>{
    if(!includeSnippets)return row;
    if(!_snippet)return row;
    const {table,column,rowid,match}=_snippet;
    if(!['structured_fts','structured_fragment_fts'].includes(table))throw Error('SEARCH_SNIPPET_SOURCE_INVALID');
    return {...row,...this.db.prepare(`SELECT snippet(${table},${column},'','',' … ',18) AS snippet FROM ${table} WHERE rowid=? AND ${table} MATCH ?`).get(rowid,match)};
  });}
  committedWordPage(word,limit,offset){
    const match='"'+word.replace(/"/g,'""')+'"';
    const rows=this.db.prepare(`WITH current_fragments AS MATERIALIZED (
      SELECT p.document_id,d.current_revision_id AS revision_id,p.fts_rowid AS hit_rowid,bm25(structured_fragment_fts) AS score
      FROM structured_fragment_fts f JOIN structured_fragment_rows p ON p.fts_rowid=f.rowid
      JOIN structured_fragment_heads h ON h.document_id=p.document_id AND h.scope=p.scope
      JOIN structured_documents d ON d.document_id=p.document_id
      WHERE structured_fragment_fts MATCH ? AND p.scope='committed' AND h.revision_id=d.current_revision_id
    ), matches AS MATERIALIZED (
      SELECT document_id,revision_id,hit_rowid,min(score) AS score,'structured_fragment_fts' AS source FROM current_fragments GROUP BY document_id
      UNION ALL
      SELECT p.document_id,d.current_revision_id,p.fts_rowid,bm25(structured_fts),'structured_fts'
      FROM structured_fts f JOIN structured_search_rowids p ON p.fts_rowid=f.rowid
      JOIN structured_fts_content stored ON stored.id=p.fts_rowid AND stored.c0=p.document_id
      JOIN structured_documents d ON d.document_id=p.document_id AND d.current_revision_id=stored.c1
      WHERE structured_fts MATCH ? AND NOT EXISTS(
        SELECT 1 FROM structured_fragment_heads h WHERE h.document_id=d.document_id AND h.scope='committed' AND h.revision_id=d.current_revision_id
      )
    ), page AS (
      SELECT * FROM matches ORDER BY score,document_id COLLATE NOCASE,document_id LIMIT ? OFFSET ?
    )
    SELECT page.*,summary.total FROM (SELECT count(*) AS total FROM matches) summary LEFT JOIN page ON true
    ORDER BY score,document_id COLLATE NOCASE,document_id`).all(match,match,limit,offset);
    return {total:rows[0]?.total||0,rows:rows.filter(row=>row.document_id!==null).map(({hit_rowid,source,total,...row})=>({
      ...row,_snippet:{table:source,column:source==='structured_fts'?2:3,rowid:hit_rowid,match}
    }))};
  }
  committedWordsPage(words,limit,offset){
    if(words.length===1)return this.committedWordPage(words[0],limit,offset);
    const matches=JSON.stringify(words.map(word=>'"'+word.replace(/"/g,'""')+'"'));
    const rows=this.db.prepare(`WITH terms AS MATERIALIZED (
      SELECT CAST(key AS INTEGER) AS term_index,value AS expression FROM json_each(?)
    ), fragments AS MATERIALIZED (
      SELECT terms.term_index,p.document_id,d.current_revision_id AS revision_id,p.fts_rowid AS hit_rowid,
        bm25(structured_fragment_fts) AS score,'structured_fragment_fts' AS source
      FROM terms CROSS JOIN structured_fragment_fts f JOIN structured_fragment_rows p ON p.fts_rowid=f.rowid
      JOIN structured_fragment_heads h ON h.document_id=p.document_id AND h.scope=p.scope
      JOIN structured_documents d ON d.document_id=p.document_id
      WHERE structured_fragment_fts MATCH terms.expression AND p.scope='committed' AND h.revision_id=d.current_revision_id
    ), legacy AS MATERIALIZED (
      SELECT terms.term_index,p.document_id,d.current_revision_id AS revision_id,p.fts_rowid AS hit_rowid,
        bm25(structured_fts) AS score,'structured_fts' AS source
      FROM terms CROSS JOIN structured_fts f JOIN structured_search_rowids p ON p.fts_rowid=f.rowid
      JOIN structured_fts_content stored ON stored.id=p.fts_rowid AND stored.c0=p.document_id
      JOIN structured_documents d ON d.document_id=p.document_id AND d.current_revision_id=stored.c1
      WHERE structured_fts MATCH terms.expression AND NOT EXISTS (
        SELECT 1 FROM structured_fragment_heads h WHERE h.document_id=d.document_id AND h.scope='committed' AND h.revision_id=d.current_revision_id
      )
    ), per_term AS (
      SELECT *,row_number() OVER(PARTITION BY document_id,term_index ORDER BY score,hit_rowid) AS best
      FROM (SELECT * FROM fragments UNION ALL SELECT * FROM legacy)
    ), ranked AS MATERIALIZED (
      SELECT document_id,revision_id,sum(score) AS score,
        max(CASE WHEN term_index=0 THEN hit_rowid END) AS hit_rowid,
        max(CASE WHEN term_index=0 THEN source END) AS source
      FROM per_term WHERE best=1 GROUP BY document_id HAVING count(*)=?
    ), page AS (
      SELECT * FROM ranked ORDER BY score,document_id COLLATE NOCASE,document_id LIMIT ? OFFSET ?
    )
    SELECT page.*,summary.total FROM (SELECT count(*) AS total FROM ranked) summary LEFT JOIN page ON true
    ORDER BY score,document_id COLLATE NOCASE,document_id`).all(matches,words.length,limit,offset);
    const match='"'+words[0].replace(/"/g,'""')+'"';
    return {total:rows[0]?.total||0,rows:rows.filter(row=>row.document_id!==null).map(({source,hit_rowid,total,...row})=>({
      ...row,_snippet:{table:source,column:source==='structured_fts'?2:3,rowid:hit_rowid,match}
    }))};
  }
  searchWords(words,{notes=false}={}){
    const intersect=(sets)=>{
      let result=null;
      for(const rows of sets){const current=new Map();for(const row of rows){const prior=current.get(row.document_id);if(!prior||row.score<prior.score)current.set(row.document_id,row);}
        if(result===null)result=current;else for(const [id,row] of result){const hit=current.get(id);if(!hit)result.delete(id);else result.set(id,{...row,score:row.score+hit.score});}
      }return result||new Map();
    };
    const metadata=notes?words.map(word=>this.termHits(word,'metadata')):words.map(()=>[]);
    const active=new Map(notes?this.db.prepare(this.activeDraftQuery()).all().map(row=>[row.document_id,row]):[]);
    const committed=intersect(words.map((word,i)=>[...this.legacyTermHits(word),...this.termHits(word,'committed'),...metadata[i]].filter(row=>!active.has(row.document_id))));
    if(notes){
      const draft=intersect(words.map((word,i)=>[...this.termHits(word,'draft'),...metadata[i].filter(row=>active.has(row.document_id))]));
      for(const [id,row] of draft)committed.set(id,{...row,revision_id:active.get(id).revision_id,working_revision:active.get(id).working_revision});
    }
    return [...committed.values()].sort((a,b)=>a.score-b.score||a.document_id.localeCompare(b.document_id));
  }
}
