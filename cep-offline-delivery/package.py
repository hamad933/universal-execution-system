import hashlib, json, pathlib, zipfile
root=pathlib.Path('cep-qualification')
plan=json.loads(pathlib.Path('cep-offline-delivery/target-plan.json').read_text(encoding='utf-8'))
assert len(plan['files'])==138
def oid(data):
    return hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()
out=pathlib.Path('CEP_EVENT222_OFFLINE_TARGET_3478e84a.zip')
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
    for r in plan['files']:
        p=r['path']; data=(root/p).read_bytes()
        assert len(data)==r['targetBytes'] and oid(data)==r['targetBlob'],p
        r['targetSHA256']=hashlib.sha256(data).hexdigest()
        z.writestr('target/'+p,data)
    z.writestr('manifest.json',json.dumps(plan,indent=2,sort_keys=True))
print('PASS_EXACT_TARGET_BUNDLE',len(plan['files']),out.stat().st_size,hashlib.sha256(out.read_bytes()).hexdigest())
