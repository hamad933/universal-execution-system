import fs from 'node:fs';import crypto from 'node:crypto';import assert from 'node:assert/strict';
const m=JSON.parse(fs.readFileSync('source-manifest.json','utf8'));
assert.equal(m.commit,'32e39ec389c1e7c5987bab55fb4560649779c7eb');assert.equal(m.tree,'18e06e16b04e983e5ed0addacdd875f85128c5d4');assert.equal(m.files.length,889);
for(const x of m.files){const b=fs.readFileSync(x.path);assert.equal(b.length,x.size,x.path);assert.equal(crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),x.blob,x.path);}
assert(!fs.existsSync('database/cep.sqlite'),'PRIVATE_DB_NOT_ALLOWED_IN_UES');
console.log('PORTABLE_UEFI_SOURCE_EXACT',m.commit,m.tree,m.files.length);
