import fs from 'node:fs';import crypto from 'node:crypto';import assert from 'node:assert/strict';import {stripTypeScriptTypes} from 'node:module';
const m=JSON.parse(fs.readFileSync('source-manifest.json','utf8'));
assert.equal(m.commit,'078bf1509b84eaa3a65cce7a93236be4490b0ba8');assert.equal(m.tree,'4c7f0621e48a16697ab3d771f079eb018bc0f4d4');assert.equal(m.files.length,890);
for(const x of m.files){const b=fs.readFileSync(x.path);assert.equal(b.length,x.size,x.path);assert.equal(crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),x.blob,x.path);}
assert(!fs.existsSync('database/cep.sqlite'),'PRIVATE_DB_NOT_ALLOWED_IN_UES');
const original=fs.readFileSync('stack/native-typescript/foundation/operational/appliance-actions.ts','utf8');
const lines=original.split('\n');const generated=stripTypeScriptTypes(original,{mode:'strip'}).split('\n').map((line,index)=>!line.trim()&&lines[index]?.trim()?(line.endsWith('\r')?'\r':''):line).join('\n');
assert.equal(generated,fs.readFileSync('dist/foundation/operational/appliance-actions.js','utf8'),'generated parity');
console.log('NATIVE_SOURCE_OBSERVATION_SOURCE_EXACT_AND_GENERATED_PARITY',m.commit,m.tree,m.files.length);
