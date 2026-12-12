import pathlib,json,hashlib,zipfile,io,base64,textwrap,os,subprocess
root=pathlib.Path(__file__).resolve().parent
candidate='e2c1118c3002a5dd2dbc1382bfd4effc0130586f'
base_stage='5b99ae27f199f6308c6368c48f0e4d8cc3fda9db'
base_commit='6c60fe97e2fcd4670c9113d197a347430c56ecba'
light_commit='2f116e1be6793f651a8d6d224fbe540096ac0df8'
delta_dir=pathlib.Path(os.environ['RUNNER_TEMP'])/'cep-exact-spatial-paste-delta'
d=json.loads((delta_dir/'DELTA_MANIFEST.json').read_text(encoding='utf-8'))
assert d['baseCommit']==base_commit and d['stage']==candidate
owners=["foundation/accepted-runtime","foundation/spatial/spawn","foundation/spatial/collections","foundation/spatial","foundation/spatial/contextual-tools","adapters/labs/domain","adapters/enterprise/domain","adapters/visualize/domain","adapters/visualize/coordinated-transfer","surfaces/visualize/surface","adapters/scenarios/domain","surfaces/scenarios/presentation","adapters/structured-documents","adapters/persistence/local-persistence-client"]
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
data=buf.getvalue();name='CEP_LOCAL_EXACT_SPATIAL_PASTE_FIX_'+candidate[:8]
template=(root/'installer-template.ps1').read_text(encoding='utf-8')
for key,value in {'__INSTALLER_ID__':name,'__BASE__':base_commit,'__PRIOR__':base_commit,'__MAIN__':candidate,'__LIGHT__':light_commit,'__PAYLOAD_SHA256__':sha(data),'__PAYLOAD_B64__':'\n'.join(textwrap.wrap(base64.b64encode(data).decode(),120))}.items():
 assert template.count(key)==1,key
 template=template.replace(key,value)
out=pathlib.Path(os.environ['RUNNER_TEMP'])/'cep-spatial-installer';out.mkdir(exist_ok=True)
ps=out/(name+'.ps1');ps.write_bytes(template.encode('ascii'))
(root/'installer-manifest.json').write_text(json.dumps(m,indent=2),encoding='utf-8')
print('INSTALLER_BUILD '+json.dumps({'file':ps.name,'sha256':sha(ps.read_bytes()),'bytes':ps.stat().st_size,'files':len(m['files']),'base':base_commit,'candidate':candidate}),flush=True)
