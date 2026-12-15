import fs from 'node:fs';import crypto from 'node:crypto';import assert from 'node:assert/strict';import {stripTypeScriptTypes} from 'node:module';import {spawnSync} from 'node:child_process';
const m=JSON.parse(fs.readFileSync('source-manifest.json','utf8'));
assert.equal(m.commit,'0845662d68ad8485d55dbbb315161f8256228bcf');assert.equal(m.tree,'623eb8b13172bfbf779c0a8db5981f268206502e');assert.equal(m.files.length,898);
assert.equal(new Set(m.files.map(x=>x.path)).size,898);
for(const x of m.files){const b=fs.readFileSync(x.path);assert.equal(b.length,x.size,x.path);assert.equal(crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),x.blob,x.path);}
assert(!fs.existsSync('database/cep.sqlite'),'PRIVATE_DB_NOT_ALLOWED_IN_UES');
for(const p of ['foundation/operational/appliance-actions','foundation/operational/guest-display','foundation/operational/native-device-window','foundation/operational/node-session-route','foundation/operational/terminal-host','main','adapters/native-appliance-runtime']){
 const original=fs.readFileSync('stack/native-typescript/'+p+'.ts','utf8'),lines=original.split('\n');
 const generated=stripTypeScriptTypes(original,{mode:'strip'}).split('\n').map((line,index)=>!line.trim()&&lines[index]?.trim()?(line.endsWith('\r')?'\r':''):line).join('\n');
 assert.equal(generated,fs.readFileSync('dist/'+p+'.js','utf8'),'generated parity: '+p);
 assert.equal(spawnSync(process.execPath,['--check','dist/'+p+'.js'],{stdio:'inherit'}).status,0);
}
assert.deepEqual(fs.readFileSync('stack/native-typescript/foundation/extensions.css'),fs.readFileSync('dist/foundation/extensions.css'));
for(const p of ['appliances/catalog-import.mjs','appliances/engine-tools.mjs','appliances/native-engine.mjs','appliances/portable-native-lab.mjs','appliances/source-maintenance.mjs','persistence/native-appliance-provider.mjs','persistence/original-db-writer-lock.mjs','appliances/display-custody.mjs','appliances/ethernet-fabric.mjs','appliances/qemu-process-custody.mjs','server.mjs']){
 assert.equal(spawnSync(process.execPath,['--check','stack/local-runtime/'+p],{stdio:'inherit'}).status,0);
}
assert.equal(spawnSync(process.env.CEP_APPLIANCE_PYTHON||'python',['-c','import ast,sys,pathlib; [ast.parse(pathlib.Path(p).read_text(encoding="utf-8")) for p in sys.argv[1:]]','stack/local-runtime/appliances/vbox-source-control.py','stack/local-runtime/appliances/vbox_installed_com.py'],{stdio:'inherit'}).status,0);
console.log('PASS_EVENT238_EXACT_SOURCE_SYNTAX_GENERATED_PARITY',m.commit,m.tree,m.files.length);
