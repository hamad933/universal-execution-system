import base64,gzip,hashlib,io,json,os,pathlib,subprocess,tempfile,zipfile
from collections import Counter
H=lambda b:hashlib.sha256(b).hexdigest()
G=lambda b:hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
N=lambda b:H(b.replace(b'\r\n',b'\n'))
engine=gzip.decompress(pathlib.Path('cep-offline-delivery/rehearsal-engine.ps1.gz').read_bytes())
assert H(engine)=='b855e107a5d07bef3014e4507a650b8cc454a8d3cf17eec63a05ad7ea406e0a9',H(engine)
plan=json.loads(pathlib.Path('cep-offline-delivery/target-plan.json').read_text())
rows=plan['files']; assert len(rows)==138
targets={r['path']:(pathlib.Path('cep-qualification')/r['path']).read_bytes() for r in rows}
by={r['path']:r for r in rows}
caps={k:v for k,v in targets.items()}
srcs=[r['path'] for r in rows if r['path'].startswith('stack/native-typescript/') and r['path'].endswith('.ts')]
# An exact release delta with 17 synthetic source/runtime pairs plus one tool.
selected=set(srcs[:17]+['tools/koc-reader-projection.mjs'])
marker=b'\n// SYNTHETIC_CAPTURE_PREIMAGE_ONLY\n'
for p in list(selected):
    if p.startswith('stack/native-typescript/'):
        d='dist/'+p[len('stack/native-typescript/'):-3]+'.js'
        assert d in targets,d
        selected.add(d)
assert len(selected)==35,len(selected)
for p in selected: caps[p]=targets[p]+marker
for r in rows:
    p=r['path'];t=targets[p];c=caps[p]
    assert G(t)==r['targetBlob']
    gen=None
    if p.startswith('dist/'):
        q=p[5:]
        if q.startswith('vendor/katex/'):gen='support/vendor/katex/'+('katex.min.cjs' if q.endswith('katex.min.mjs') else 'LICENSE')
        elif q.endswith('.js'):gen='stack/native-typescript/'+q[:-3]+'.ts'
        elif q.endswith('.css'):gen='stack/native-typescript/'+q
        assert gen in by,(p,gen)
    r.update(targetSHA256=H(t),captureSHA256=H(c),captureBytes=len(c),captureBlob=G(c),captureNormSHA256=N(c),targetNormSHA256=N(t),captureState='MODIFIED',captureTracked=bool(r['baseBlob']),captureLocalHeadBlob=None,priorCaptures=[],localHeadSHA256=None,localHeadNormSHA256=None,baseSHA256=None,baseNormSHA256=None,generatedFrom=gen)
blobs={H(v):v for v in list(targets.values())+list(caps.values())}
plan.update(format='cep.offline.convergence.event222.v2',localCapture={'head':'968f5c8362ed9ec65c923805796f8b16ed3e293c','event':222},payloadStats={'uniqueBlobs':len(blobs)})
with tempfile.TemporaryDirectory(prefix='cep_offline_rehearsal_',dir=os.environ.get('RUNNER_TEMP')) as work:
    w=pathlib.Path(work);repo=w/'repo';repo.mkdir()
    payload=io.BytesIO()
    with zipfile.ZipFile(payload,'w',zipfile.ZIP_DEFLATED) as z:
        for k,v in blobs.items():z.writestr('blobs/'+k,v)
        z.writestr('manifest.json',json.dumps(plan))
    raw=payload.getvalue()
    script=w/'installer.ps1'
    script.write_text(engine.decode().replace('__PAYLOAD__',base64.b64encode(raw).decode()).replace('__PAYLOAD_SHA__',H(raw)).replace('__EXPECTED_PATHS__','\n'.join(r['path'] for r in rows)),encoding='utf-8-sig')
    def git(*args):
        return subprocess.check_output(['git','-C',str(repo),*args],stderr=subprocess.STDOUT).decode().strip()
    git('init','-b','writer/codex-serial')
    git('config','user.email','synthetic@example.invalid');git('config','user.name','Synthetic rehearsal')
    git('config','core.autocrlf','false')
    def put(p,b):
        f=repo/p;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(b)
    for p,b in caps.items():put(p,b)
    for p in ['AGENTS.md','00_READ_FIRST.md','authority/OWNER_CURRENT_RULES.json']:put(p,b'{}')
    for p in ['AGENTS.md','00_READ_FIRST.md','authority/OWNER_CURRENT_RULES.json']+[r['path'] for r in rows if r['baseBlob']]:git('add','--',p)
    git('commit','-m','Synthetic-only preimage')
    put('local-owner-only.txt',b'preserve')
    db=w/'data'/'operational';db.mkdir(parents=True)
    for n in ['cep.sqlite','cep.sqlite-wal','cep.sqlite-shm']:(db/n).write_bytes(('synthetic '+n).encode())
    def custody():
        return (git('rev-parse','HEAD'),(repo/'.git'/'index').read_bytes(),(repo/'local-owner-only.txt').read_bytes(),{x.name:x.read_bytes() for x in db.iterdir()})
    orig=custody()
    parser=subprocess.run(['powershell.exe','-NoProfile','-Command',"$e=$null;$t=$null;[System.Management.Automation.Language.Parser]::ParseFile('"+str(script)+"',[ref]$t,[ref]$e)|Out-Null;if($e.Count){$e|Out-String|Write-Error;exit 1}"],capture_output=True,text=True)
    assert parser.returncode==0,parser.stdout+parser.stderr
    receipts=[]
    def invoke(case,apply=False,ok=True,expected=None):
        a=['powershell.exe','-NoProfile','-ExecutionPolicy','Bypass','-File',str(script),'-Root',str(repo)]
        if apply:a.append('-Apply')
        r=subprocess.run(a,capture_output=True,encoding='utf-8',errors='replace')
        try:x=json.loads(r.stdout.strip().splitlines()[-1])
        except Exception:raise AssertionError((case,r.returncode,r.stdout[-2000:],r.stderr[-2000:]))
        assert (r.returncode==0)==ok,(case,x.get('status'),x.get('error'),x.get('conflicts',[])[:8],r.stderr[-1000:])
        if expected is not None:assert x['plannedChanges']==expected,(case,x['plannedChanges'],x.get('error'))
        assert custody()==orig,case
        print('INSTALLER_CASE',case,x['status'],x['plannedChanges'],x['writesCompleted'],flush=True)
        receipts.append({'case':case,'status':x['status'],'planned':x['plannedChanges'],'writes':x['writesCompleted']})
        return x
    invoke('plan_35',expected=35);assert all((repo/p).read_bytes()==v for p,v in caps.items())
    invoke('apply_35',apply=True,expected=35);assert all((repo/p).read_bytes()==v for p,v in targets.items())
    invoke('idempotent',apply=True,expected=0)
    # Non-overlapping later authored edit and corresponding generated edit.
    p=srcs[0];d='dist/'+p[len('stack/native-typescript/'):-3]+'.js'
    local=b'// SYNTHETIC_LATER_LOCAL_EDIT\n'
    put(p,local+caps[p]);put(d,local+caps[d])
    invoke('context_preservation',apply=True,expected=2)
    assert (repo/p).read_bytes()==local+targets[p] and (repo/d).read_bytes()==local+targets[d]
    invoke('context_idempotent',apply=True,expected=0)
    # Overlap must stop the entire write set, including other eligible changes.
    put(p,caps[p].replace(b'SYNTHETIC_CAPTURE_PREIMAGE_ONLY',b'SYNTHETIC_CONFLICTING_LOCAL_EDIT'))
    put(d,caps[d]);tool='tools/koc-reader-projection.mjs';put(tool,caps[tool])
    snapshot={q:(repo/q).read_bytes() for q in targets}
    x=invoke('conflict_zero_writes',apply=True,ok=False)
    assert x['writesCompleted']==0 and x['conflicts'] and all((repo/q).read_bytes()==v for q,v in snapshot.items())
    for q,v in targets.items():put(q,v)
    new=next(r for r in rows if not r['baseBlob'] and not r['generatedFrom'])
    (repo/new['path']).unlink()
    invoke('new_path',apply=True,expected=1);assert (repo/new['path']).read_bytes()==targets[new['path']]
    existing=next(r for r in rows if r['baseBlob'] and not r['generatedFrom'])
    (repo/existing['path']).unlink()
    x=invoke('missing_existing_source_stop',apply=True,ok=False);assert x['writesCompleted']==0 and not (repo/existing['path']).exists()
    put(existing['path'],targets[existing['path']])
    # Historical fixture is deliberately outside write set.
    put('stack/native-typescript/adapters/library-fixtures.ts',b'local historical test fixture sentinel')
    invoke('local_fixture_preserved',apply=True,expected=0)
    assert (repo/'stack/native-typescript/adapters/library-fixtures.ts').read_bytes()==b'local historical test fixture sentinel'
    print('PASS_OFFLINE_INSTALLER_ENGINE',json.dumps(receipts),flush=True)
