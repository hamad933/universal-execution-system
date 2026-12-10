import {createHash} from 'node:crypto';

const columns=[['note_tags','manual_order','INTEGER NOT NULL DEFAULT 0'],['note_tags','version','INTEGER NOT NULL DEFAULT 1'],['note_smart_views','manual_order','INTEGER NOT NULL DEFAULT 0']];
export const NOTES_MIGRATION_IDENTITY=[3,'notes-organization-order-cas',createHash('sha256').update(JSON.stringify(columns)).digest('hex')];
/** Additive, restart-safe migration. Existing identities, memberships and query bytes survive. */
export function migrateNotesMetadata(db){
  const checksum=createHash('sha256').update(JSON.stringify(columns)).digest('hex');
  db.transaction(()=>{
    for(const [table,column,definition] of columns){
      const existing=db.prepare(`PRAGMA table_info(${table})`).all();
      if(!existing.some(row=>row.name===column))db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
    db.prepare('INSERT OR IGNORE INTO schema_migrations(version,name,checksum,applied_at) VALUES(?,?,?,?)').run(3,'notes-organization-order-cas',checksum,new Date().toISOString());
  });
}
