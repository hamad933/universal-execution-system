import fs from 'node:fs';import crypto from 'node:crypto';import assert from 'node:assert/strict';import {stripTypeScriptTypes} from 'node:module';
const m=JSON.parse(fs.readFileSync('source-manifest.json','utf8'));
assert.equal(m.commit,'e483bb39e1a6cdf65413a23e37af082ecdffb503');assert.equal(m.tree,'f901f97f881a1b42ad7f4517aa7aa900dd34c608');assert.equal(m.files.length,891);
for(const x of m.files){const b=fs.readFileSync(x.path);assert.equal(b.length,x.size,x.path);assert.equal(crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),x.blob,x.path);}
assert(!fs.existsSync('database/cep.sqlite'),'PRIVATE_DB_NOT_ALLOWED_IN_UES');
const original=fs.readFileSync('stack/native-typescript/foundation/operational/appliance-actions.ts','utf8');
const lines=original.split('\n');const generated=stripTypeScriptTypes(original,{mode:'strip'}).split('\n').map((line,index)=>!line.trim()&&lines[index]?.trim()?(line.endsWith('\r')?'\r':''):line).join('\n');
assert.equal(generated,fs.readFileSync('dist/foundation/operational/appliance-actions.js','utf8'),'generated parity');
console.log('SOURCE_SESSION_MAINTENANCE_EXACT',m.commit,m.tree,m.files.length);
