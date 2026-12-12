import pathlib,json,hashlib,zipfile,io,base64,textwrap,os
root=pathlib.Path(__file__).resolve().parent
d=json.loads((root/'delta-manifest.json').read_text(encoding='utf-8'))
m={'base':d['base'],'prior':d['priorPublished'],'target':d['target'],'light':d['targetLight'],'files':[]}
def sha(b):return hashlib.sha256(b).hexdigest()
def blob(b):return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
assert len(d['files'])==20
buf=io.BytesIO()
with zipfile.ZipFile(buf,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
 for f in d['files']:
  path=f['path'];before=(root/'base'/path).read_bytes();prior=(root/'prior'/path).read_bytes();after=(root.parent/'cep-qualification'/path).read_bytes()
  assert blob(before)==f['before']['blob'] and len(before)==f['before']['size'],path
  assert blob(after)==f['after']['blob'] and len(after)==f['after']['size'],path
  assert blob(prior)==f['prior']['blob'] and len(prior)==f['prior']['size'],path
  m['files'].append({'path':path,'beforeSha256':sha(before),'priorSha256':sha(prior),'afterSha256':sha(after),'beforeBytes':len(before),'priorBytes':len(prior),'afterBytes':len(after)})
  for prefix,raw in [('before/',before),('prior/',prior),('after/',after)]:
   info=zipfile.ZipInfo(prefix+path);info.compress_type=zipfile.ZIP_DEFLATED;z.writestr(info,raw,compresslevel=9)
 info=zipfile.ZipInfo('manifest.json');info.compress_type=zipfile.ZIP_DEFLATED
 z.writestr(info,json.dumps(m,separators=(',',':')).encode(),compresslevel=9)
data=buf.getvalue();name='CEP_LOCAL_STRUCTURAL_MUTATION_CAMERA_FIX_'+d['target'][:8]
template=(root/'installer-template.ps1').read_text(encoding='utf-8')
for key,value in {'__INSTALLER_ID__':name,'__BASE__':d['base'],'__PRIOR__':d['priorPublished'],'__MAIN__':d['target'],'__LIGHT__':d['targetLight'],'__PAYLOAD_SHA256__':sha(data),'__PAYLOAD_B64__':'\n'.join(textwrap.wrap(base64.b64encode(data).decode(),120))}.items():
 assert template.count(key)==1,key
 template=template.replace(key,value)
out=pathlib.Path(os.environ['RUNNER_TEMP'])/'cep-camera-installer';out.mkdir(exist_ok=True)
ps=out/(name+'.ps1');ps.write_bytes(template.encode('ascii'))
(root/'installer-manifest.json').write_text(json.dumps(m,indent=2),encoding='utf-8')
print('INSTALLER_BUILD '+json.dumps({'file':ps.name,'sha256':sha(ps.read_bytes()),'bytes':ps.stat().st_size,'files':len(m['files']),'main':d['target'],'light':d['targetLight']}),flush=True)
