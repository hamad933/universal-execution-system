import pathlib,json,hashlib,zipfile,io,base64,textwrap,os,subprocess
root=pathlib.Path(__file__).resolve().parent
candidate='ce713491b5ccbde7b4e10ad79e84b86ca27346df'
proof_stage='99b8c12ef31b2b234420eeb071b72cc5d092bb80'
base_stage='368ad02ed365d00cb4e8bc87edb2987d5e4e1a04'
base_commit='30ea501b54b9e8fff44341d835e71eb683ea56d8'
light_commit='11f418a7ed91eb4fe533bf1583f393da0692d46d'
delta_dir=root.parent/'cep-qualification'
d=json.loads((delta_dir/'qualified-view-parity-delta.json').read_text(encoding='utf-8'))
assert d['baseCommit']==base_commit and d['stage']==proof_stage
owners=["adapters/visualize/coordinated-transfer","adapters/visualize/domain","surfaces/scenarios/presentation","surfaces/visualize/surface"]
expected={p for owner in owners for p in ['stack/native-typescript/'+owner+'.ts','dist/'+owner+'.js']}
assert len(d['files'])==len(expected) and {f['path'] for f in d['files']}==expected
m={'base':base_commit,'prior':base_commit,'target':candidate,'light':light_commit,'files':[]}
def sha(b):return hashlib.sha256(b).hexdigest()
def blob(b):return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
buf=io.BytesIO()
with zipfile.ZipFile(buf,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
 for f in d['files']:
  path=f['path']
  before=subprocess.check_output(['git','show',base_stage+':cep-qualification/'+path],cwd=root.parent)
  after=(delta_dir/path).read_bytes()
  assert blob(before)==f['beforeBlob'],path
  assert blob(after)==f['blob'] and len(after)==f['size'] and sha(after)==f['sha256'],path
  m['files'].append({'path':path,'beforeSha256':sha(before),'priorSha256':sha(before),'afterSha256':sha(after),'beforeBytes':len(before),'priorBytes':len(before),'afterBytes':len(after)})
  for prefix,raw in [('before/',before),('prior/',before),('after/',after)]:
   info=zipfile.ZipInfo(prefix+path);info.compress_type=zipfile.ZIP_DEFLATED;z.writestr(info,raw,compresslevel=9)
  for basis in ['base','prior']:
   target=root/basis/path;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(before)
 info=zipfile.ZipInfo('manifest.json');info.compress_type=zipfile.ZIP_DEFLATED
 z.writestr(info,json.dumps(m,separators=(',',':')).encode(),compresslevel=9)
data=buf.getvalue();name='CEP_LOCAL_VIEW_PASTE_PARITY_FIX_'+candidate[:8]
template=(root/'installer-template.ps1').read_text(encoding='utf-8')
for key,value in {'__INSTALLER_ID__':name,'__BASE__':base_commit,'__PRIOR__':base_commit,'__MAIN__':candidate,'__LIGHT__':light_commit,'__PAYLOAD_SHA256__':sha(data),'__PAYLOAD_B64__':'\n'.join(textwrap.wrap(base64.b64encode(data).decode(),120))}.items():
 assert template.count(key)==1,key
 template=template.replace(key,value)
out=pathlib.Path(os.environ['RUNNER_TEMP'])/'cep-view-parity-installer';out.mkdir(exist_ok=True)
ps=out/(name+'.ps1');ps.write_bytes(template.encode('ascii'))
(root/'installer-manifest.json').write_text(json.dumps(m,indent=2),encoding='utf-8')
print('INSTALLER_BUILD '+json.dumps({'file':ps.name,'sha256':sha(ps.read_bytes()),'bytes':ps.stat().st_size,'files':len(m['files']),'base':base_commit,'candidate':candidate}),flush=True)
