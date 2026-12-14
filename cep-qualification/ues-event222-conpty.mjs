import assert from 'node:assert/strict';import {ConptyTerminalManager} from './stack/local-runtime/terminal/conpty-terminal-manager.mjs';
const manager=new ConptyTerminalManager();assert.equal(manager.available(),true,JSON.stringify(manager.descriptor()));
const session=manager.open({executable:'powershell.exe',args:['-NoLogo','-NoProfile','-Command','[Console]::WriteLine("CEP_EVENT222_CONPTY_OK"); exit 0']});
let output='',cursor=0;const deadline=Date.now()+30000;
while(Date.now()<deadline){const r=manager.output(session.id,cursor);output+=Buffer.from(r.dataBase64,'base64').toString('utf8');cursor=r.nextCursor;if(r.state==='completed'&&!r.hasMore){assert.equal(r.exitCode,0);assert.ok(output.includes('CEP_EVENT222_CONPTY_OK'),JSON.stringify(output));console.log('PASS_EVENT222_OFFICIAL_CONPTY',{provider:manager.descriptor().providerId,exitCode:r.exitCode,bytes:cursor});process.exit(0);}await new Promise(r=>setTimeout(r,100));}
console.error('FAIL_EVENT222_CONPTY_DEADLINE',JSON.stringify({state:manager.session(session.id)?.state,bytes:cursor,marker:output.includes('CEP_EVENT222_CONPTY_OK')}));process.exit(1);
