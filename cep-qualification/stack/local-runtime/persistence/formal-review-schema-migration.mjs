import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {normalizeSchemaSql as normalized} from './schema-contract-comparison.mjs';
const schemaContract=JSON.parse(readFileSync(new URL('./schema-contract-v10-v11.json',import.meta.url),'utf8'));
export const FORMAL_REVIEW_SCHEMA_SQL=readFileSync(new URL('./schema-formal-reviews-v10.sql',import.meta.url),'utf8');
const hash=s=>createHash('sha256').update(s).digest('hex');
export const FORMAL_REVIEW_MIGRATION=[10,'formal-review-versioned-schema',hash(FORMAL_REVIEW_SCHEMA_SQL)];
const fail=code=>{throw Object.assign(new Error(code),{code})};
const tables=['cep_formal_review_events','cep_formal_review_authorities'];
// Canonical comparison includes not only table SQL but exact index, trigger,
// column and FK behavior. No silent repair or writes to legacy tables.
function fingerprint(db,table){
 const sql=db.prepare("SELECT type,sql FROM sqlite_master WHERE name=?").get(table);
 const indexes=db.prepare(`PRAGMA index_list(${table})`).all().map(ix=>({
  name:ix.name,unique:ix.unique,origin:ix.origin,partial:ix.partial,
  columns:db.prepare(`PRAGMA index_xinfo(${ix.name})`).all().map(c=>({seqno:c.seqno,cid:c.cid,name:c.name,desc:c.desc,coll:c.coll,key:c.key}))
 })).sort((a,b)=>a.name.localeCompare(b.name));
 const triggers=db.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name=? ORDER BY name").all(table);
 return {
  sql:{type:sql?.type,normalized:normalized(sql?.sql)},
  columns:db.prepare(`PRAGMA table_xinfo(${table})`).all(),
  foreignKeys:db.prepare(`PRAGMA foreign_key_list(${table})`).all(),
  indexes,triggers
 };
}
export function assertFormalReviewSchema(db){
 for(const table of tables){
  const expected=schemaContract[table];
  const declared=FORMAL_REVIEW_SCHEMA_SQL.match(new RegExp('CREATE TABLE IF NOT EXISTS '+table+'\\s*\\([\\s\\S]*?\\);','i'))?.[0];
  if(!declared||normalized(declared)!==expected.sql.normalized||JSON.stringify(fingerprint(db,table))!==JSON.stringify(expected))fail('REVIEW_SCHEMA_LEGACY_DIVERGENCE_STOP');
 }
}
export function migrateFormalReviewSchema(db){
 db.transaction(()=>{
  db.exec(FORMAL_REVIEW_SCHEMA_SQL);
  assertFormalReviewSchema(db);
  const prior=db.prepare('SELECT name,checksum FROM schema_migrations WHERE version=10').get();
  if(prior&&(prior.name!==FORMAL_REVIEW_MIGRATION[1]||prior.checksum!==FORMAL_REVIEW_MIGRATION[2]))fail('REVIEW_SCHEMA_MIGRATION_IDENTITY_MISMATCH');
  if(!prior)db.prepare('INSERT INTO schema_migrations(version,name,checksum,applied_at) VALUES(?,?,?,?)').run(...FORMAL_REVIEW_MIGRATION,new Date().toISOString());
 });
}
