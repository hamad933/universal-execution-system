import fs from 'node:fs';import crypto from 'node:crypto';import assert from 'node:assert/strict';
const m=JSON.parse(fs.readFileSync('source-manifest.json','utf8'));
assert.equal(m.commit,'186d84f9be7bf83b9cc6564b83565f2bed69f2f5');assert.equal(m.tree,'8dc3fbecc9bf27c6a25ef7f5ca37307923919ebe');assert.equal(m.files.length,884);
for(const x of m.files){const b=fs.readFileSync(x.path);assert.equal(b.length,x.size,x.path);assert.equal(crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),x.blob,x.path);}
assert(!fs.existsSync('database/cep.sqlite'),'PRIVATE_DB_NOT_ALLOWED_IN_UES');
console.log('EVENT229_SOURCE_EXACT',m.commit,m.tree,m.files.length);
