import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
export const DOMAIN_SLOTS_SQL=readFileSync(new URL('./schema-domain-slots-v8.sql',import.meta.url),'utf8');
const digest=value=>createHash('sha256').update(value).digest('hex');
export const DOMAIN_SLOTS_MIGRATION=[8,'typed-domain-working-slots-and-intents',digest(DOMAIN_SLOTS_SQL)];
const fail=code=>{throw Object.assign(Error(code),{code})};
function classify(row){
 const p=JSON.parse(row.payload_json);
 if(p?.schema!=='cep.domain.draft.v1')return {domain:row.domain,stateId:row.state_id,slotKind:'COMMITTED'};
 const kind=p.operation==='AUTOSAVE_DRAFT_ONLY'?'DRAFT':p.operation==='RECOVERY_POINT_ONLY'?'RECOVERY':null;
 if(!kind||p.domain!==row.domain||typeof p.baseStateId!=='string'||!p.baseStateId.trim()||p.baseStateId.length>300||p.authorityMutation!==false||p.formalTransition!==false||row.state_id!==p.baseStateId+'::'+kind.toLowerCase()||!Number.isSafeInteger(p.baseRevision)||p.baseRevision<0)fail('WORKING_SLOT_LEGACY_AMBIGUOUS_STOP');
 return {domain:row.domain,stateId:p.baseStateId,slotKind:kind};
}
/** Copy once into typed identity; original rows and operation bytes are never overwritten. */
export function migrateDomainSlots(db,canonical){
 db.transaction(()=>{
  const prior=db.prepare('SELECT name,checksum FROM schema_migrations WHERE version=8').get();
  if(prior){if(prior.name!==DOMAIN_SLOTS_MIGRATION[1]||prior.checksum!==DOMAIN_SLOTS_MIGRATION[2])fail('SCHEMA_MIGRATION_IDENTITY_MISMATCH');return;}
  const current=db.prepare('SELECT * FROM local_working_states').all(),history=db.prepare('SELECT * FROM local_working_state_versions').all(),operations=db.prepare('SELECT * FROM domain_working_operations').all();
  const mappings=new Map();
  for(const row of [...current,...history]){
   if(digest(row.payload_json)!==row.digest)fail('WORKING_SLOT_LEGACY_DIGEST_STOP');
   const target=classify(row),key=canonical([row.domain,row.state_id]),prior=mappings.get(key);
   if(prior&&canonical(prior)!==canonical(target))fail('WORKING_SLOT_LEGACY_AMBIGUOUS_STOP');
   mappings.set(key,target);
  }
  db.exec(DOMAIN_SLOTS_SQL);
  const targets=new Set();
  const inventory=(table,key,row,t)=>db.prepare('INSERT INTO domain_working_legacy_inventory VALUES(?,?,?,?,?,?,?)').run(table,canonical(key),canonical(row),digest(canonical(row)),t.domain,t.stateId,t.slotKind);
  for(const row of current){const t=mappings.get(canonical([row.domain,row.state_id])),key=canonical([t.domain,t.stateId,t.slotKind]);if(targets.has(key))fail('WORKING_SLOT_LEGACY_COLLISION_STOP');targets.add(key);db.prepare('INSERT INTO domain_working_slots VALUES(?,?,?,?,?,?,?)').run(t.domain,t.stateId,t.slotKind,row.revision,row.payload_json,row.digest,row.updated_at);inventory('local_working_states',[row.domain,row.state_id],row,t)}
  for(const row of history){const t=mappings.get(canonical([row.domain,row.state_id]));db.prepare('INSERT INTO domain_working_slot_versions VALUES(?,?,?,?,?,?,?)').run(t.domain,t.stateId,t.slotKind,row.revision,row.payload_json,row.digest,row.updated_at);inventory('local_working_state_versions',[row.domain,row.state_id,row.revision],row,t)}
  for(const row of operations){
   const t=mappings.get(canonical([row.domain,row.state_id]));if(!t)fail('WORKING_SLOT_LEGACY_OPERATION_ORPHAN_STOP');
   let prior;try{prior=JSON.parse(row.receipt_json);}catch{fail('WORKING_SLOT_LEGACY_OPERATION_RECEIPT_STOP');}
   if(!prior||prior.ok!==true||prior.persisted!==true||!Number.isSafeInteger(prior.revision)||prior.revision<1)fail('WORKING_SLOT_LEGACY_OPERATION_RECEIPT_STOP');
   const version=history.find(v=>v.domain===row.domain&&v.state_id===row.state_id&&v.revision===prior.revision);if(!version)fail('WORKING_SLOT_LEGACY_OPERATION_ORPHAN_STOP');
   // A receipt must identify the immutable version whose intent we reconstruct.
   // Preserve mismatched legacy bytes and roll back rather than publishing a
   // migrated operation that can never pass its own historical readback.
   if(prior.digest!==version.digest)fail('WORKING_SLOT_LEGACY_OPERATION_RECEIPT_STOP');
   const payload=JSON.parse(version.payload_json),workingBase=t.slotKind==='COMMITTED'?null:{stateId:t.stateId,revision:payload.baseRevision};
   const expectedRevision=prior.revision-1,intentDigest=digest(canonical({domain:t.domain,stateId:t.stateId,slotKind:t.slotKind,expectedRevision,payload,workingBase}));
   db.prepare('INSERT INTO domain_working_slot_operations VALUES(?,?,?,?,?,?)').run(t.domain,t.stateId,t.slotKind,row.operation_id,intentDigest,canonical({...prior,operationId:row.operation_id,intentDigest,slotIdentity:t}));inventory('domain_working_operations',[row.domain,row.state_id,row.operation_id],row,t);
  }
  db.prepare('INSERT INTO schema_migrations VALUES(?,?,?,?)').run(...DOMAIN_SLOTS_MIGRATION,new Date().toISOString());
 });
}
