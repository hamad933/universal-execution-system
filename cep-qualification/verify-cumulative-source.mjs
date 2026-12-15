import fs from 'node:fs';import crypto from 'node:crypto';import assert from 'node:assert/strict';
const m=JSON.parse(fs.readFileSync('source-manifest.json','utf8'));
assert.equal(m.commit,'bfa706e2c29c1c40cd594c6997c9d44e148f17b3');assert.equal(m.tree,'571703da3fc87ef369d505b547086cd37d1a08ce');assert.equal(m.files.length,889);
for(const x of m.files){const b=fs.readFileSync(x.path);assert.equal(b.length,x.size,x.path);assert.equal(crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),x.blob,x.path);}
assert(!fs.existsSync('database/cep.sqlite'),'PRIVATE_DB_NOT_ALLOWED_IN_UES');
console.log('CUMULATIVE_SOURCE_EXACT',m.commit,m.tree,m.files.length);
