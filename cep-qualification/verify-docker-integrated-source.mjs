import fs from 'node:fs';import crypto from 'node:crypto';import assert from 'node:assert/strict';
const m=JSON.parse(fs.readFileSync('source-manifest.json','utf8'));
assert.equal(m.commit,'db21bf9b2f9dee1669fd41481f9b6193d4d3fc74');assert.equal(m.tree,'c4918f33b8dd18549a558ccc0eedd73b2c67ad9e');assert.equal(m.files.length,889);
for(const x of m.files){const b=fs.readFileSync(x.path);assert.equal(b.length,x.size,x.path);assert.equal(crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),x.blob,x.path);}
assert(!fs.existsSync('database/cep.sqlite'),'PRIVATE_DB_NOT_ALLOWED_IN_UES');
console.log('DOCKER_INTEGRATED_SOURCE_EXACT',m.commit,m.tree,m.files.length);
