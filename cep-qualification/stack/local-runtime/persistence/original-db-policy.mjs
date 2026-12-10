import {readFileSync,readdirSync,existsSync,lstatSync,realpathSync} from 'node:fs';
import {resolve,join,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
const schemaRoot=fileURLToPath(new URL('./',import.meta.url));
const approvedSchemas=new Set(readdirSync(schemaRoot).filter(n=>/^schema[-\w]*\.sql$/.test(n)).map(n=>readFileSync(join(schemaRoot,n),'utf8')));
const fail=code=>{throw Object.assign(new Error(code),{code})};
export function admitOriginalDatabasePath(path,env=process.env){
 const defaultRoot=fileURLToPath(new URL('../runtime-data/',import.meta.url));
 const expected=resolve(env.CEP_SQLITE_PATH||join(resolve(env.CEP_LOCAL_RUNTIME_ROOT||defaultRoot),'cep.sqlite'));
 if(typeof path!=='string'||!path||path===':memory:'||/^file:/i.test(path))fail('CANONICAL_ORIGINAL_SQLITE_ONLY__NO_ISOLATED_DATABASE_CREATION');
 const actual=resolve(path);
 if(actual!==expected||basename(actual)!=='cep.sqlite'||!existsSync(actual)||!lstatSync(actual).isFile()||lstatSync(actual).isSymbolicLink()||realpathSync(actual)!==actual)fail('CANONICAL_ORIGINAL_SQLITE_ONLY__NO_ISOLATED_DATABASE_CREATION');
 return actual;
}
// Tokenize SQL literals/comments separately; quoted content cannot disguise a second statement.
export function sqlPolicyTokens(sql){
 const tokens=[];let i=0,s=String(sql||'');
 while(i<s.length){
  if(/\s/.test(s[i])){i++;continue;}
  if(s.startsWith('--',i)){i=s.indexOf('\n',i);if(i<0)break;continue;}
  if(s.startsWith('/*',i)){const end=s.indexOf('*/',i+2);if(end<0)fail('SQLITE_SQL_POLICY_REJECTED');i=end+2;continue;}
  if(s[i]==="'"||s[i]==='"'||s[i]==='`'||s[i]==='['){const q=s[i],endq=q==='['?']':q;let closed=false;i++;while(i<s.length){if(s[i]===endq){if(endq!==']'&&s[i+1]===endq){i+=2;continue;}i++;closed=true;break;}i++;}if(!closed)fail('SQLITE_SQL_POLICY_REJECTED');tokens.push(q==="'"?'LITERAL':'IDENTIFIER');continue;}
  const word=s.slice(i).match(/^[A-Za-z_][A-Za-z_0-9]*/);if(word){tokens.push(word[0].toUpperCase());i+=word[0].length;continue;}
  tokens.push(s[i++]);
 }return tokens;
}
export function assertOriginalDatabaseSql(sql,{schema=false}={}){
 if(schema&&approvedSchemas.has(sql))return true;
 const t=sqlPolicyTokens(sql);if(!t.length)fail('SQLITE_SQL_POLICY_REJECTED');
 // Route authorization through owning providers. Prevent unrestricted SQL erasure,
 // not legitimate bounded DELETE or test-owned fixture cleanup.
 if(t.some(x=>['DROP','ATTACH','DETACH','VACUUM'].includes(x))||t[0]==='CREATE')fail('SQLITE_DESTRUCTIVE_SQL_FORBIDDEN');
 if(t.includes('DELETE')&&(!t.includes('WHERE')||/\bWHERE\s+(?:TRUE\b|1\s*=\s*(?:1\b|\?)(?:\s*(?:;|$)))/i.test(String(sql))))fail('SQLITE_UNSCOPED_DELETE_FORBIDDEN');
 if(t.includes('ALTER')){
  // Only the exact existing additive Notes migration is allowed here.
  if(!/^ALTER TABLE (note_tags ADD COLUMN (manual_order INTEGER NOT NULL DEFAULT 0|version INTEGER NOT NULL DEFAULT 1)|note_smart_views ADD COLUMN manual_order INTEGER NOT NULL DEFAULT 0)$/i.test(String(sql).trim()))fail('SQLITE_DESTRUCTIVE_SQL_FORBIDDEN');
  return true;
 }
 const ends=t.filter(x=>x===';').length;if(ends>1||ends===1&&t.at(-1)!==';')fail('SQLITE_MULTIPLE_STATEMENTS_FORBIDDEN');
 if(t[0]==='PRAGMA'){
  const readOnly=new Set(['QUICK_CHECK','INTEGRITY_CHECK','FOREIGN_KEY_CHECK','TABLE_INFO','TABLE_XINFO','INDEX_LIST','INDEX_XINFO','FOREIGN_KEY_LIST','JOURNAL_MODE','DATA_VERSION']);
  if(!readOnly.has(t[1])||t.includes('='))fail('SQLITE_PRAGMA_MUTATION_FORBIDDEN');return true;
 }
 if(!['SELECT','WITH','INSERT','UPDATE','DELETE','REPLACE'].includes(t[0]))fail('SQLITE_SQL_POLICY_REJECTED');
 if(t[0]==='WITH'&&!t.some(x=>['SELECT','INSERT','UPDATE','DELETE'].includes(x)))fail('SQLITE_SQL_POLICY_REJECTED');
 return true;
}
