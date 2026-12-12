import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';
const cwd=path.resolve('cep-qualification'),manifestPath=path.join(cwd,'source-manifest.json'),base=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
assert.equal(base.commit,"6c60fe97e2fcd4670c9113d197a347430c56ecba");
const changes=["stack/native-typescript/foundation/accepted-runtime.ts","stack/native-typescript/foundation/spatial/spawn.ts","stack/native-typescript/foundation/spatial/collections.ts","stack/native-typescript/foundation/spatial.ts","stack/native-typescript/foundation/spatial/contextual-tools.ts","stack/native-typescript/adapters/labs/domain.ts","stack/native-typescript/adapters/enterprise/domain.ts","stack/native-typescript/adapters/visualize/domain.ts","stack/native-typescript/adapters/visualize/coordinated-transfer.ts","stack/native-typescript/surfaces/visualize/surface.ts","stack/native-typescript/adapters/scenarios/domain.ts","stack/native-typescript/surfaces/scenarios/presentation.ts","stack/native-typescript/adapters/structured-documents.ts","stack/native-typescript/adapters/persistence/local-persistence-client.ts"];
const allowed=new Set([...changes,...changes.map(p=>p.replace(/^stack\/native-typescript\//,'dist/').replace(/\.ts$/,'.js'))]);
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const before=new Map(base.files.map(f=>[f.path,f]));
const proofChanges=new Set(['scripts/owner-residual-ui-cdp-proof.mjs','ues-mounted-proof.mjs']);
for(const f of base.files){if(changes.includes(f.path)||proofChanges.has(f.path))continue;const b=fs.readFileSync(path.join(cwd,f.path));assert.equal(blob(b),f.blob,'BASE_CUSTODY:'+f.path);}
execFileSync(process.execPath,['tools/build-runtime.mjs'],{cwd,stdio:'inherit'});
let delta=[];for(const f of base.files){const b=fs.readFileSync(path.join(cwd,f.path)),sha=blob(b);if(sha!==f.blob){assert.ok(allowed.has(f.path)||proofChanges.has(f.path),'UNEXPECTED_PRODUCT_DELTA:'+f.path);if(allowed.has(f.path))delta.push({path:f.path,beforeBlob:f.blob,blob:sha,size:b.length,sha256:createHash('sha256').update(b).digest('hex')});f.blob=sha;f.size=b.length;}}
for(const f of allowed)assert.ok(delta.some(d=>d.path===f),'EXPECTED_CHANGED_PATH:'+f);
const out=path.resolve(process.env.RUNNER_TEMP,'cep-exact-spatial-paste-delta');fs.mkdirSync(out,{recursive:true});
for(const f of delta){const target=path.join(out,f.path);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(cwd,f.path),target);}
const proofPath='scripts/owner-exact-spatial-paste-cdp-proof.mjs',proofBytes=fs.readFileSync(path.join(cwd,proofPath));base.files.push({path:proofPath,blob:blob(proofBytes),size:proofBytes.length});
const stage=process.env.GITHUB_SHA;base.commit='ISOLATED_CANDIDATE:'+stage;base.baseCommit="6c60fe97e2fcd4670c9113d197a347430c56ecba";base.tree=null;
fs.writeFileSync(manifestPath,JSON.stringify(base,null,2)+'\n');fs.writeFileSync(path.join(out,'DELTA_MANIFEST.json'),JSON.stringify({baseCommit:base.baseCommit,stage,files:delta},null,2)+'\n');
console.log('PASS_PINNED_CANDIDATE_BUILD',JSON.stringify({stage,files:delta.length,base:base.baseCommit}));
