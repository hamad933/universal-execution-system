import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {normalizeSchemaSql as normalize} from './schema-contract-comparison.mjs';
const schemaContract=JSON.parse(readFileSync(new URL('./schema-contract-v10-v11.json',import.meta.url),'utf8'));

export const NOTES_INTENT_SCHEMA_SQL=readFileSync(new URL('./schema-notes-intent-v11.sql',import.meta.url),'utf8');
const sha256=x=>createHash('sha256').update(x).digest('hex');
export const NOTES_INTENT_MIGRATION=[11,'notes-operation-intent-journal-v11',sha256(NOTES_INTENT_SCHEMA_SQL)];
const fail=code=>{throw Object.assign(new Error(code),{code})};
function fingerprint(db){
 const name='note_operation_journal';
 const row=db.prepare('SELECT type,sql FROM sqlite_master WHERE name=?').get(name);
 const indexes=db.prepare('PRAGMA index_list('+name+')').all().map(ix=>({
  name:ix.name,unique:ix.unique,origin:ix.origin,partial:ix.partial,
  columns:db.prepare('PRAGMA index_xinfo('+ix.name+')').all().map(c=>({
   seqno:c.seqno,cid:c.cid,name:c.name,desc:c.desc,coll:c.coll,key:c.key
  }))
 })).sort((a,b)=>a.name.localeCompare(b.name));
 return {
  sql:{type:row?.type,normalized:normalize(row?.sql)},
  columns:db.prepare('PRAGMA table_xinfo('+name+')').all(),
  foreignKeys:db.prepare('PRAGMA foreign_key_list('+name+')').all(),
  indexes,
  triggers:db.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name=? ORDER BY name").all(name)
 };
}
export function assertNotesIntentSchema(db){
 const expected=schemaContract.note_operation_journal;
 const declared=NOTES_INTENT_SCHEMA_SQL.match(/CREATE TABLE IF NOT EXISTS note_operation_journal\s*\([\s\S]*?\);/i)?.[0];
 if(!declared||normalize(declared)!==expected.sql.normalized||JSON.stringify(fingerprint(db))!==JSON.stringify(expected))fail('NOTES_INTENT_SCHEMA_LEGACY_DIVERGENCE_STOP');
}
export function migrateNotesIntentSchema(db){
 db.transaction(()=>{
  const prior=db.prepare('SELECT name,checksum FROM schema_migrations WHERE version=11').get();
  if(prior&&(prior.name!==NOTES_INTENT_MIGRATION[1]||prior.checksum!==NOTES_INTENT_MIGRATION[2]))fail('NOTES_INTENT_MIGRATION_IDENTITY_MISMATCH');
  db.exec(NOTES_INTENT_SCHEMA_SQL);
  assertNotesIntentSchema(db);
  if(!prior)db.prepare('INSERT INTO schema_migrations(version,name,checksum,applied_at) VALUES(?,?,?,?)').run(...NOTES_INTENT_MIGRATION,new Date().toISOString());
 });
}
