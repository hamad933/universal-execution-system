import fs from 'node:fs';import crypto from 'node:crypto';import assert from 'node:assert/strict';
const m=JSON.parse(fs.readFileSync('source-manifest.json','utf8'));
assert.equal(m.commit,'16995de8ec567bca3c9de56f37d0ac71c9f7d95d');assert.equal(m.tree,'5fdb68728c40cad73b6bd848df02f034ecc369da');assert.equal(m.files.length,889);
for(const x of m.files){const b=fs.readFileSync(x.path);assert.equal(b.length,x.size,x.path);assert.equal(crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),x.blob,x.path);}
assert(!fs.existsSync('database/cep.sqlite'),'PRIVATE_DB_NOT_ALLOWED_IN_UES');
console.log('DOCKER_RELAY_SOURCE_EXACT',m.commit,m.tree,m.files.length);
