import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const sql=readFileSync(new URL('./schema-w03-enterprise-publications-v14.sql',import.meta.url),'utf8');
const hash=value=>createHash('sha256').update(value).digest('hex');
export const W03_ENTERPRISE_PUBLICATIONS_MIGRATION=[14,'w03-enterprise-immutable-publications',hash(sql)];
export function migrateW03EnterprisePublications(db){
 return db.transaction(()=>{
  const [version,name,digest]=W03_ENTERPRISE_PUBLICATIONS_MIGRATION;
  const prior=db.prepare('SELECT name,checksum FROM schema_migrations WHERE version=?').get(version);
  if(prior){if(prior.name!==name||prior.checksum!==digest)throw Error('SCHEMA_MIGRATION_IDENTITY_MISMATCH');return {applied:false};}
  const rows=db.prepare('SELECT domain,object_id,revision_id,definition_json,definition_digest FROM w03_published_revisions').all();
  for(const row of rows)if(hash(row.definition_json)!==row.definition_digest)throw Error('W03_MIGRATION_PUBLICATION_DIGEST_MISMATCH');
  db.exec(sql);
  const migrated=db.prepare('SELECT domain,object_id,revision_id,definition_json,definition_digest FROM w03_published_revisions').all();
  const index=r=>[r.domain,r.object_id,r.revision_id,r.definition_json,r.definition_digest].join('\u0000');
  if(rows.length!==migrated.length||rows.map(index).sort().join('\n')!==migrated.map(index).sort().join('\n'))throw Error('W03_MIGRATION_PUBLICATION_PRESERVATION_MISMATCH');
  db.prepare('INSERT INTO schema_migrations(version,name,checksum,applied_at) VALUES(?,?,?,?)').run(version,name,digest,new Date().toISOString());
  return {applied:true,preserved:rows.length};
 });
}
