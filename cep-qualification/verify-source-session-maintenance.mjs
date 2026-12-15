import fs from 'node:fs';import crypto from 'node:crypto';import assert from 'node:assert/strict';import {stripTypeScriptTypes} from 'node:module';
const m=JSON.parse(fs.readFileSync('source-manifest.json','utf8'));
assert.equal(m.commit,'365ed2d6aa4a678062548f2ceed17f8df686369a');assert.equal(m.tree,'b47dd2217b9b657e6f73ec9270dae2c910429eee');assert.equal(m.files.length,893);
for(const x of m.files){const b=fs.readFileSync(x.path);assert.equal(b.length,x.size,x.path);assert.equal(crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),x.blob,x.path);}
assert(!fs.existsSync('database/cep.sqlite'),'PRIVATE_DB_NOT_ALLOWED_IN_UES');
const original=fs.readFileSync('stack/native-typescript/foundation/operational/appliance-actions.ts','utf8');
const lines=original.split('\n');const generated=stripTypeScriptTypes(original,{mode:'strip'}).split('\n').map((line,index)=>!line.trim()&&lines[index]?.trim()?(line.endsWith('\r')?'\r':''):line).join('\n');
assert.equal(generated,fs.readFileSync('dist/foundation/operational/appliance-actions.js','utf8'),'generated parity');
console.log('SOURCE_SESSION_MAINTENANCE_EXACT',m.commit,m.tree,m.files.length);
