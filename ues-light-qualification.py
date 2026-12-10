# Reuse the existing official light owner; transport/publication is handled separately.
import importlib.util, pathlib, tempfile, json, hashlib, os
root=pathlib.Path.cwd().resolve()
prior_path=root.parent/"cep-light-prior"
spec=importlib.util.spec_from_file_location("official_light",root.parent/"official-release-light.py")
official=importlib.util.module_from_spec(spec)
os.environ["CEP_EXPECTED_MAIN"]="3bd852b21b8bf82c6c402b9b043fd64d7b33e40b"
spec.loader.exec_module(official)
prior_manifest=json.loads((prior_path/"manifest.json").read_text(encoding="utf-8"))
prior=(prior_path/"cep.sqlite").read_bytes()
assert prior_manifest["seed_sha256"]==official.digest(prior)
assert prior_manifest["seed_bytes"]==len(prior)
with tempfile.TemporaryDirectory(prefix="cep-release-light-ues-") as td:
 stage=pathlib.Path(td).resolve()
 db=stage/"cep.sqlite"
 db.write_bytes(prior);prior_facts=official.facts(db)
 official.initialize(db);current=official.facts(db)
 seed=prior if current["ledger"]==prior_facts["ledger"] else db.read_bytes()
 assert 0<len(seed)<=official.MAX_SEED and len(seed)<75055104
 verified=stage/"verified";verified.mkdir()
 portable=verified/"cep.sqlite";portable.write_bytes(seed)
 assert official.facts(portable)==current
 (root/"database").mkdir(exist_ok=True)
 official.smoke(seed,stage)
 manifest={"format":"cep-release-light-v1","source_main":"3bd852b21b8bf82c6c402b9b043fd64d7b33e40b","source_tree":"3c3979a87df14dbee7fbfd0f1a1360e3127875ce","main_database_bytes":75055104,"seed_bytes":len(seed),"seed_sha256":official.digest(seed),"schema_version":current["schema_version"],"migration_ledger":current["ledger"],"nonempty_tables":current["nonempty_tables"],"excluded_main_paths":[".github/workflows/release-light-sync.yml",".github/workflows/windows-validation.yml",".ues/git-cli-probe.ps1",".ues/git-cli-push.ps1",".ues/repository-native-push.json",".ues/repository-native.json","README.md","database/cep.sqlite"],"qualification":"WINDOWS_LIGHT_SETUP_PROVIDER_HTTP_PASS"}
 out=pathlib.Path(os.environ["RUNNER_TEMP"])/"cep-light-qualification";out.mkdir()
 (out/"cep.sqlite").write_bytes(seed)
 (out/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n",encoding="utf-8",newline="\n")
 print("PASS_UES_OFFICIAL_LIGHT_OWNER",json.dumps({"source":manifest["source_main"],"tree":manifest["source_tree"],"seed_bytes":len(seed),"seed_sha256":manifest["seed_sha256"],"schema":manifest["schema_version"],"priorSeedReused":seed==prior,"officialWorkflowBlob":"bfda2c59cd2b23ab6bd29f9a446bb3a5b7192aa5","mode":"PREPUBLICATION_QUALIFICATION_ONLY"}),flush=True)
 print("LIGHT_MANIFEST_JSON",json.dumps(manifest,separators=(",",":")),flush=True)
