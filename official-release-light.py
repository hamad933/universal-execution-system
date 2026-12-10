import hashlib, json, os, pathlib, re, shutil, sqlite3, subprocess, tempfile, time, urllib.request
from collections import Counter

ROOT=pathlib.Path.cwd().resolve()
EXPECTED=os.environ["CEP_EXPECTED_MAIN"]
DB="database/cep.sqlite"
LIGHT="refs/heads/release-light"
MANIFEST=".release-light.json"
README="README.md"
MAX_SEED=4*1024*1024
def require(ok,msg):
    if not ok: raise RuntimeError(msg)
def git(*args, data=None, env=None):
    return subprocess.check_output(["git",*args],input=data,env=env,stderr=None)
def ref(name):
    p=subprocess.run(["git","ls-remote","--exit-code","--heads","origin",name],stdout=subprocess.PIPE,check=False)
    if p.returncode==2: return None
    require(p.returncode==0,"remote ref read failed")
    lines=p.stdout.decode("ascii").splitlines()
    require(len(lines)==1 and lines[0].split("\t")[1]==name,"ambiguous remote ref")
    return lines[0].split("\t")[0]
def tree(rev):
    result={}
    for rec in git("ls-tree","-r","-z",rev).split(b"\0"):
        if not rec: continue
        meta,path=rec.split(b"\t",1);mode,kind,oid=meta.decode("ascii").split()
        path=path.decode("utf-8")
        require(kind=="blob","unsupported non-blob: "+path)
        result[path]=(mode,oid)
    return result
def digest(b): return hashlib.sha256(b).hexdigest()
def blob(rev,path): return git("show",rev+":"+path)
def excluded(path): return path.startswith((".github/",".ues/")) or path in (DB,README,MANIFEST)
def facts(db):
    c=sqlite3.connect(db.resolve().as_uri()+"?mode=ro",uri=True)
    try:
        versions=c.execute("SELECT version,name,checksum FROM schema_migrations ORDER BY version").fetchall()
        counts={}
        for schema,name,kind,*_ in c.execute("PRAGMA table_list"):
            if schema!="main" or kind not in ("table","virtual") or name.startswith("sqlite_"): continue
            n=c.execute('SELECT count(*) FROM "'+name.replace('"','""')+'"').fetchone()[0]
            counts[name]=n
        require(versions and [v[0] for v in versions]==list(range(1,versions[-1][0]+1)),"migration ledger incomplete")
        for table in ("structured_documents","structured_revisions","note_catalog","note_collections","user_organization_nodes","domain_working_slots","sealed_results","rq_source_revisions"):
            require(table in counts and counts[table]==0,"seed contains product data or missing table: "+table)
        # Allow only migration receipts and provider-created technical singleton/control rows.
        nonempty={k:v for k,v in sorted(counts.items()) if v}
        require(set(nonempty)<= {"schema_migrations","note_search_epoch"},"unexpected nonempty seed tables: "+str(nonempty))
        require(nonempty.get("note_search_epoch")==1,"required singleton missing")
        return {"schema_version":versions[-1][0],"ledger":versions,"nonempty_tables":nonempty,"table_count":len(counts)}
    finally: c.close()
NODE_INIT="""import {CepSqlitePersistenceProvider} from './stack/local-runtime/persistence/sqlite-persistence-provider.mjs';
const p=new CepSqlitePersistenceProvider({databasePath:process.env.CEP_SQLITE_PATH});
try{const h=p.connection.runtimeHealth();if(!h.ok)throw Error('seed provider not ready');console.log('PASS provider schema '+h.schemaVersion);p.connection.checkpoint();}finally{p.close()}"""
def initialize(db):
    env=dict(os.environ,CEP_SQLITE_PATH=str(db),CEP_LOCAL_RUNTIME_ROOT=str(db.parent))
    subprocess.run(["node","--input-type=module","-e",NODE_INIT],env=env,check=True,timeout=120)
def http(url,kind):
    with urllib.request.urlopen(url,timeout=3) as r:
        require(r.status==200,"HTTP status")
        data=r.read()
    if kind=="json": require(json.loads(data).get("ok") is True,"API not ready: "+url)
    elif kind=="html": require(b"<html" in data.lower(),"UI HTML missing")
    else: require(len(data)>0,"empty asset")
def smoke(seed,stage):
    # The Windows checkout is isolated, never the Owner's machine. Replace only
    # the fixture in this checkout with the exact candidate bytes before setup.
    (ROOT/DB).write_bytes(seed)
    appdata=stage/"appdata";appdata.mkdir()
    env=dict(os.environ,LOCALAPPDATA=str(appdata))
    setup=["powershell.exe","-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",str(ROOT/"scripts/setup.ps1")]
    subprocess.run(setup,env=env,check=True,timeout=180)
    personal=appdata/"CEP_PRIVATE_RELEASE"/"cep.sqlite"
    require(personal.read_bytes()==seed,"initial setup copied wrong DB")
    # Existing personal database must survive a subsequent setup; use a harmless
    # marker in this disposable copy, not the candidate seed.
    c=sqlite3.connect(personal)
    try:
        c.execute("CREATE TABLE release_light_setup_probe(value TEXT)")
        c.execute("INSERT INTO release_light_setup_probe VALUES ('preserve existing personal DB')")
        c.commit()
    finally:c.close()
    personal_before=personal.read_bytes()
    subprocess.run(setup,env=env,check=True,timeout=180)
    require(personal.read_bytes()==personal_before,"setup overwrote personal database")
    require((ROOT/DB).read_bytes()==seed,"setup altered tracked seed")
    # Boot a separate exact seed copy through the normal server/provider.
    runtime=stage/"runtime";runtime.mkdir()
    runtime_db=runtime/"cep.sqlite";runtime_db.write_bytes(seed)
    env=dict(os.environ,CEP_SQLITE_PATH=str(runtime_db),CEP_LOCAL_RUNTIME_ROOT=str(runtime),
             CEP_STAGING_ROOT=str(runtime/"staging"),CEP_LOCAL_RUNTIME_HOST="127.0.0.1",CEP_LOCAL_RUNTIME_PORT="4174")
    with open(stage/"api.log","wb") as api_log,open(stage/"ui.log","wb") as ui_log:
        procs=[]
        try:
            procs.append(subprocess.Popen(["node","stack/local-runtime/server.mjs"],env=env,stdout=api_log,stderr=subprocess.STDOUT))
            procs.append(subprocess.Popen(["node","tools/serve.mjs","--port","4173","--host","127.0.0.1"],stdout=ui_log,stderr=subprocess.STDOUT))
            for i in range(100):
                require(all(p.poll() is None for p in procs),"API/UI exited before readiness")
                try:
                    http("http://127.0.0.1:4174/v1/capabilities","json")
                    http("http://127.0.0.1:4173/","html")
                    break
                except Exception:
                    time.sleep(.3)
            else: raise RuntimeError("API/UI readiness timeout")
            http("http://127.0.0.1:4174/v1/rq/descriptor","json")
            for name in ("startup.js","main.js","foundation/donor.css","vendor/xterm/xterm.mjs"):
                http("http://127.0.0.1:4173/"+name,"asset")
            print("PASS exact light seed setup, preserve personal DB, API/RQ/UI/assets",flush=True)
        finally:
            for p in reversed(procs):
                if p.poll() is None:p.terminate()
                try:p.wait(timeout=10)
                except subprocess.TimeoutExpired:p.kill();p.wait()
    for name in ("api.log","ui.log"):
        print(name,(stage/name).read_text(encoding="utf-8",errors="replace")[-1800:],flush=True)
def main():
    require(os.environ.get("GITHUB_REPOSITORY")=="hamad933/CEP_PRIVATE_RELEASE","private repo binding")
    require(re.fullmatch("[a-f0-9]{40}",EXPECTED) is not None,"expected exact main SHA")
    require(git("rev-parse","HEAD").decode().strip()==EXPECTED,"checkout mismatch")
    if ref("refs/heads/main")!=EXPECTED:
        print("SKIP: newer main exists; do not publish obsolete snapshot");return
    src=tree(EXPECTED)
    require(DB in src and README in src,"expected source fixture and README")
    require(MANIFEST not in src,"main contains reserved light manifest")
    for path,(mode,oid) in src.items():
        if not excluded(path):
            require(not re.search(r"\.(?:sqlite3?|db)(?:-wal|-shm|-journal)?$",path,re.I),"unexpected tracked DB path: "+path)
            require(mode!="120000","unexpected symlink: "+path)
    original_size=int(git("cat-file","-s",src[DB][1]))
    old=ref(LIGHT)
    previous=None
    if old:
        git("fetch","--no-tags","--depth=1","origin",LIGHT)
        require(git("rev-parse","FETCH_HEAD").decode().strip()==old,"release-light changed during fetch")
        previous=json.loads(blob(old,MANIFEST))
        require(previous.get("format")=="cep-release-light-v1","unrecognized existing branch; refusing overwrite")
        require(previous.get("seed_sha256")==digest(blob(old,DB)),"previous seed digest mismatch")
    with tempfile.TemporaryDirectory(prefix="cep-release-light-") as td:
        stage=pathlib.Path(td).resolve()
        db=stage/"cep.sqlite"
        if old:
            prior=blob(old,DB);db.write_bytes(prior);prior_facts=facts(db)
        else:
            prior=None;prior_facts=None;db.touch()
        initialize(db)
        current=facts(db)
        if prior is not None and current["ledger"]==prior_facts["ledger"]:
            seed=prior
        else:
            seed=db.read_bytes()
        require(0<len(seed)<=MAX_SEED and len(seed)<original_size,"seed size exceeds budget")
        # Independently reopen the chosen portable bytes, not a live WAL.
        verified=stage/"verified";verified.mkdir()
        portable=verified/"cep.sqlite";portable.write_bytes(seed)
        require(facts(portable)==current,"seed portable readback mismatch")
        smoke(seed,stage)
        print("MAIN_DATABASE_BYTES",original_size,"SEED_BYTES",len(seed),"SCHEMA",current["schema_version"],"NONEMPTY",current["nonempty_tables"],flush=True)
        # Build an alternate Git index from exact main blobs; never copy the large
        # database, workflow controls, or main history into release-light.
        env=dict(os.environ,GIT_INDEX_FILE=str(stage/"light.index"))
        git("read-tree",EXPECTED,env=env)
        excluded_paths=[p for p in src if excluded(p)]
        if excluded_paths:
            git("update-index","--force-remove","-z","--stdin",data=b"\0".join(p.encode() for p in excluded_paths)+b"\0",env=env)
        manifest={"format":"cep-release-light-v1","source_main":EXPECTED,
                  "source_tree":git("rev-parse",EXPECTED+"^{tree}").decode().strip(),
                  "main_database_bytes":original_size,"seed_bytes":len(seed),"seed_sha256":digest(seed),
                  "schema_version":current["schema_version"],"migration_ledger":current["ledger"],
                  "nonempty_tables":current["nonempty_tables"],
                  "excluded_main_paths":sorted(excluded_paths),"qualification":"WINDOWS_LIGHT_SETUP_PROVIDER_HTTP_PASS"}
        readme=("# CEP Private Release - lightweight distribution\n\n"
                "This independently rooted branch mirrors the product files of qualified main snapshots. "
                "It contains a compact, provider-initialized SQLite template without demo documents, notes, "
                "collections, saved states, or test records. Required migration receipts and control rows remain. "
                "The full test fixture and Windows qualification workflow remain on main.\n\n"
                "## Windows setup\n\n"
                "Use the existing Node.js 22.16.0, Git, and Windows PowerShell installation.\n\n"
                "    .\\scripts\\doctor.ps1\n    .\\scripts\\setup.ps1\n    .\\scripts\\start.ps1\n\n"
                "UI: http://127.0.0.1:4173. API: http://127.0.0.1:4174. "
                "Run scripts\\stop.ps1 before updating. Setup installs database\\cep.sqlite only if "
                "%LOCALAPPDATA%\\CEP_PRIVATE_RELEASE\\cep.sqlite does not exist; it never replaces the personal database. "
                "Existing personal copies migrate through the official provider. Never commit personal data or WAL/SHM files.\n\n"
                "## Lightweight clone and refresh\n\n"
                "    git clone --single-branch --branch release-light --no-tags https://github.com/hamad933/CEP_PRIVATE_RELEASE.git\n"
                "    git pull --ff-only\n\n"
                "For an initial shallow clone add --depth=1. Do not merge main, fetch all branches, or "
                "run full-fixture qualification against this empty seed. The main qualification remains authoritative. "
                "The exact mirrored main SHA, seed digest and schema are recorded in .release-light.json.\n")
        def put(path,data):
            oid=git("hash-object","-w","--stdin",data=data).decode().strip()
            git("update-index","--add","--cacheinfo","100644",oid,path,env=env)
            return ("100644",oid)
        entries={DB:put(DB,seed),README:put(README,readme.encode()),MANIFEST:put(MANIFEST,(json.dumps(manifest,indent=2)+"\n").encode())}
        newtree=git("write-tree",env=env).decode().strip()
        expected={p:v for p,v in src.items() if not excluded(p)}
        expected.update(entries)
        require(tree(newtree)==expected,"exact product tree comparison failed")
        print("PASS exact main product paths",len(expected)-3,"with only declared light exceptions")
        if old and git("rev-parse",old+"^{tree}").decode().strip()==newtree:
            print("ALREADY current",old);return
        args=["-c","user.name=CEP Release Light","-c","user.email=cep-release-light@users.noreply.github.com","commit-tree",newtree]
        if old:args+=["-p",old]
        commit=git(*args,data=("Mirror qualified main "+EXPECTED+"\n").encode()).decode().strip()
        parents=git("cat-file","-p",commit).decode().split("\n\n",1)[0].splitlines()
        require([s[7:] for s in parents if s.startswith("parent ")]==([old] if old else []),"unexpected commit parent")
        require(src[DB][1]!=entries[DB][1],"large fixture blob unexpectedly included")
        require(src[DB][1] not in [oid for mode,oid in expected.values()],"large fixture blob aliases another path")
        if ref("refs/heads/main")!=EXPECTED:
            print("SKIP: main advanced during qualification");return
        require(ref(LIGHT)==old,"release-light moved concurrently")
        git("push","origin",commit+":"+LIGHT)
        require(ref(LIGHT)==commit,"remote light ref readback mismatch")
        require(ref("refs/heads/main")==EXPECTED,"main advanced concurrently after publication; next qualified sync required")
        print("PUBLISHED_LIGHT",commit,"SOURCE_MAIN",EXPECTED,"PARENT",old or "ROOT",flush=True)
        # A local full branch reachability check is possible for initial root;
        # every subsequent commit is a non-force child of the previous light tip.
        if not old:
            objects=git("rev-list","--objects",commit).decode().splitlines()
            require(not any(x.split(" ",1)[0]==src[DB][1] for x in objects),"main DB reachable")
            require(git("rev-list","--count",commit).decode().strip()=="1","initial light branch is not orphan")
            print("PASS independent root; original database blob unreachable")
if __name__=="__main__": main()

