/** R6: CEP internal RQ educational source owner. Only ADD idempotent source-grounded Demo.
 * No table copies, no resets, no production outcome claims. */
import {readFileSync} from 'node:fs';
import {canonicalJson,sha256} from '../persistence/sqlite-persistence-provider.mjs';
const raw=JSON.parse(readFileSync(new URL('../persistence/acceptance-seed/rq-rich/seed.json',import.meta.url),'utf8'));
const fail=(code,scope)=>{throw Object.assign(new Error(code),{code,scope})};
const withDigests=raw.sources.map(source=>({...source,digest:sha256(canonicalJson({sourceId:source.sourceId,revision:source.revision,locator:source.locator,comparable:source.comparable}))}));
const corpusIdentity=sha256(canonicalJson({...raw,sources:withDigests}));
const seededAt='2026-10-13T00:00:00.000Z';
export class RqEducationalCorpusProvider {
 constructor(cepPersistenceProvider){if(!cepPersistenceProvider?.connection)fail('REAL_CEP_INTERNAL_PERSISTENCE_OWNER_REQUIRED');this.provider=cepPersistenceProvider;this.db=cepPersistenceProvider.connection;}
 admit({ownerDecision,classification='EDUCATIONAL_DEMO_NOT_A_VALIDATED_EXTERNAL_RQ_SOURCE'}={}){
  if(ownerDecision!=='OWNER-20261013-CEP-ONE-ORIGINAL-SQLITE-003')fail('OWNER_DECISION_REQUIRED');
  let added=0,replayed=0;
  const ensure=(table,keys,row)=>{
   const cols=Object.keys(row),values=cols.map(k=>row[k]),previous=this.db.prepare('SELECT '+cols.join(',')+' FROM '+table+' WHERE '+keys.map(k=>k+'=?').join(' AND ')).get(...keys.map(k=>row[k]));
   if(previous){if(canonicalJson(previous)!==canonicalJson(row))fail('RQ_EDUCATIONAL_IDENTITY_CONFLICT',{table,keys:Object.fromEntries(keys.map(k=>[k,row[k]]))});replayed++;return;}
   this.db.prepare('INSERT INTO '+table+'('+cols.join(',')+') VALUES('+cols.map(()=>'?').join(',')+')').run(...values);added++;
  };
  return this.db.transaction(()=>{
   ensure('rq_seed_runs',['profile_id','run_identity'],{profile_id:raw.profileId,run_identity:raw.runIdentity,classification,corpus_identity:corpusIdentity,created_at:seededAt});
   for(const s of withDigests)ensure('rq_source_revisions',['source_id','revision'],{source_id:s.sourceId,revision:s.revision,digest:s.digest,locator:s.locator,schema_version:s.schemaVersion,title:s.title,label:s.title,publisher:s.publisher,status:s.status,excluded:s.excluded?1:0,comparable_json:canonicalJson(s.comparable),provenance_json:canonicalJson(s.provenanceRefs||[]),successor_source_id:s.successor?.sourceId||null,successor_revision:s.successor?.revision||null,seed_profile_id:raw.profileId,seed_run_identity:raw.runIdentity});
   for(const x of raw.claims)ensure('rq_claims',['claim_id','revision'],{claim_id:x.claimId,revision:x.revision,scope:x.scope,text_en:x.textEn,text_ar:x.textAr,status:x.status,confidence:x.confidence,owner:x.owner,tags_json:canonicalJson(x.tags||[]),seed_profile_id:raw.profileId,seed_run_identity:raw.runIdentity});
   for(const r of raw.relations)ensure('rq_claim_source_relations',['claim_id','claim_revision','source_id','source_revision','relation'],{claim_id:r.claimId,claim_revision:r.claimRevision,source_id:r.sourceId,source_revision:r.sourceRevision,relation:r.relation,slot:r.slot||null,anchor_label:r.anchorLabel||null,seed_profile_id:raw.profileId,seed_run_identity:raw.runIdentity});
   return {ok:true,classification,corpusIdentity,source:'INTERNAL_CEP_RQ_EDUCATIONAL_PROVIDER',counts:{sourceRevision:raw.sources.length,claims:raw.claims.length,relations:raw.relations.length,added,replayed},noDelete:true};
  });
 }
}
