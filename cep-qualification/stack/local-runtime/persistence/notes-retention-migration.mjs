import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {normalizeSchemaSql} from './schema-contract-comparison.mjs';
const sql=readFileSync(new URL('./schema-notes-retention-v13.sql',import.meta.url),'utf8');
export const NOTES_RETENTION_MIGRATION=[13,'notes-retained-organization-v13',createHash('sha256').update(sql).digest('hex')];
export function assertNotesRetentionSchema(db){for(const match of sql.matchAll(/CREATE (TABLE|VIEW) IF NOT EXISTS (\w+)([\s\S]*?);/g)){const row=db.prepare('SELECT type,sql FROM sqlite_master WHERE name=?').get(match[2]);if(row?.type!==match[1].toLowerCase()||normalizeSchemaSql(row.sql)!==normalizeSchemaSql(match[0]))throw Error('NOTES_RETENTION_SCHEMA_DIVERGENCE');}}
export function migrateNotesRetention(db){db.transaction(()=>{const [version,name,checksum]=NOTES_RETENTION_MIGRATION;const prior=db.prepare('SELECT name,checksum FROM schema_migrations WHERE version=?').get(version);if(prior&&(prior.name!==name||prior.checksum!==checksum))throw Error('NOTES_RETENTION_MIGRATION_IDENTITY_MISMATCH');db.exec(sql);assertNotesRetentionSchema(db);if(!prior)db.prepare('INSERT INTO schema_migrations(version,name,checksum,applied_at) VALUES(?,?,?,?)').run(version,name,checksum,new Date().toISOString());});}
