import fs from 'node:fs';import crypto from 'node:crypto';import assert from 'node:assert/strict';
const m=JSON.parse(fs.readFileSync('source-manifest.json','utf8'));
assert.equal(m.commit,'154901dd420743cac79fd7c6c4fcb05f4b80ab46');assert.equal(m.tree,'8af9c4ab89890e0f386123d1b596bf17c2d18390');assert.equal(m.files.length,889);
for(const x of m.files){const b=fs.readFileSync(x.path);assert.equal(b.length,x.size,x.path);assert.equal(crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),x.blob,x.path);}
assert(!fs.existsSync('database/cep.sqlite'),'PRIVATE_DB_NOT_ALLOWED_IN_UES');
console.log('PORTABLE_UEFI_SOURCE_EXACT',m.commit,m.tree,m.files.length);
