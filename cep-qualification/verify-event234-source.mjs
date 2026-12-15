import fs from 'node:fs';import crypto from 'node:crypto';import assert from 'node:assert/strict';
const m=JSON.parse(fs.readFileSync('source-manifest.json','utf8'));
assert.equal(m.commit,'3dade32edafa8ac7986c88c6804a616aac43b7ec');assert.equal(m.tree,'be66c7cfd0d85b08e0f557b645be18490ad7a1bc');assert.equal(m.files.length,888);
for(const x of m.files){const b=fs.readFileSync(x.path);assert.equal(b.length,x.size,x.path);assert.equal(crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),x.blob,x.path);}
assert(!fs.existsSync('database/cep.sqlite'),'PRIVATE_DB_NOT_ALLOWED_IN_UES');
console.log('EVENT234_SOURCE_EXACT',m.commit,m.tree,m.files.length);
