param([ValidateSet('Full','OwnerSpatialUI','OwnerTransferUI','OwnerClipboardUI','OwnerMarqueeUI','OwnerRemovalUI','OwnerSpatialClipboardUI','OwnerAuthoredRenameUI','OwnerCrossViewMoveUI','OwnerCrossDocumentHistoryUI','OwnerNotesGutterUI','OwnerReferenceMoveUI','OwnerResidualUI')][string]$Scope = 'Full')
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).ProviderPath
$Original = Join-Path $Root 'database\cep.sqlite'
$NodeExe = (Get-Command node.exe -ErrorAction Stop).Source
$TemporaryRoot = Join-Path $env:TEMP ('CEP_RELEASE_CI_' + [guid]::NewGuid().ToString('N'))
$Api = $null
$Ui = $null
$ApiPort = 4174
$UiPort = 4173

function Assert-Exit([string]$Message) {
    if ($LASTEXITCODE -ne 0) { throw "$Message (exit $LASTEXITCODE)" }
}

function Show-CepRuntimeLogs {
    param([string]$LogRoot)
    foreach ($Name in @('api.stdout','api.stderr','ui.stdout','ui.stderr')) {
        $Log = Join-Path $LogRoot $Name
        if (Test-Path -LiteralPath $Log -PathType Leaf) {
            Write-Host ('=== RUNTIME LOG ' + $Name + ' ===')
            Get-Content -LiteralPath $Log -Tail 80 -ErrorAction SilentlyContinue |
                ForEach-Object { Write-Host $_ }
        }
    }
}

Push-Location $Root
try {
    if (-not (Test-Path -LiteralPath $Original -PathType Leaf)) { throw 'Distribution database absent' }
    if ((Get-Item -LiteralPath $Original).Length -ge 99000000) { throw 'Distribution database exceeds GitHub 99MB budget' }
    New-Item -ItemType Directory -Path $TemporaryRoot -Force | Out-Null
    $Copied = Join-Path $TemporaryRoot 'cep.sqlite'

    @'
import sqlite3,sys,re
from pathlib import Path
s,t=map(Path,sys.argv[1:3])
assert s.stat().st_size < 99000000, 'SIZE'
source=sqlite3.connect(s.resolve().as_uri()+'?mode=ro',uri=True)
source.execute('PRAGMA query_only=ON')
output=sqlite3.connect(str(t))
try: source.backup(output)
finally: source.close();output.close()
c=sqlite3.connect(t.resolve().as_uri()+'?mode=ro',uri=True)
try:
    # Routine qualification must not run database-wide diagnostic scans.
    # Real FK enforcement, transactional CAS, operation-specific readback and
    # existing fixture identity assertions remain independent requirements.
    if len(sys.argv)>3 and sys.argv[3] in ('OwnerSpatialUI','OwnerTransferUI','OwnerClipboardUI','OwnerMarqueeUI','OwnerRemovalUI','OwnerSpatialClipboardUI','OwnerAuthoredRenameUI','OwnerCrossViewMoveUI','OwnerCrossDocumentHistoryUI','OwnerNotesGutterUI','OwnerReferenceMoveUI','OwnerResidualUI'):
        assert c.execute("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='domain_working_slots'").fetchone(), 'SCOPED_FIXTURE_REQUIRED'
        print('PASS isolated scoped UI fixture copied; unchanged general fixture checks reused')
        sys.exit(0)
    objs=dict(c.execute('SELECT type,count(*) FROM sqlite_schema GROUP BY type'))
    assert objs.get('table')==95 and objs.get('index')==113, objs
    import hashlib
    migrations={v:(n,h) for v,n,h in c.execute('SELECT version,name,checksum FROM schema_migrations')}
    assert sorted(migrations)==list(range(1,33)), 'MIGRATION_LEDGER'
    for version,name,filename in [(26,'canonical-document-asset-chunks','schema-structured-assets-v26.sql'),(27,'depth-independent-structured-revision-titles','schema-structured-title-headers-v27.sql'),(28,'typed-note-collection-context-policy','schema-note-collection-context-policy-v28.sql'),(29,'revision-bound-sparse-draft-search','schema-search-draft-overlays-v29.sql'),(30,'transactional-structured-revision-sequence','schema-structured-revision-sequence-v30.sql'),(31,'exact-structured-revision-chunks','schema-structured-revision-chunks-v31.sql'),(32,'transactional-notes-search-epoch','schema-note-search-epoch-v32.sql')]:
        sql=s.resolve().parents[1]/'stack'/'local-runtime'/'persistence'/filename
        assert migrations[version]==(name,hashlib.sha256(sql.read_bytes()).hexdigest()), 'MIGRATION_IDENTITY'
    for table in ('structured_assets','structured_asset_parts','structured_revision_titles','note_collection_context_policy','structured_fragment_draft_overlays','structured_revision_sequence_heads','structured_revision_chunks','structured_revision_manifests','structured_revision_parts','note_search_epoch'):
        assert c.execute('SELECT 1 FROM sqlite_schema WHERE type=? AND name=?',('table',table)).fetchone(), 'SCHEMA_TABLE:'+table
    counts={table:c.execute('SELECT count(*) FROM '+table).fetchone()[0] for table in ('structured_documents','note_catalog','note_collections','user_organization_nodes','domain_working_slots')}
    assert counts['structured_documents']>=400 and counts['note_catalog']>=50, counts
    assert counts['note_collections']>=20 and counts['user_organization_nodes']>=70
    assert counts['domain_working_slots']>=32
    assert c.execute('SELECT count(*) FROM structured_documents d LEFT JOIN structured_revisions r ON r.document_id=d.document_id AND r.revision_id=d.current_revision_id WHERE r.revision_id IS NULL').fetchone()[0]==0
    assert c.execute('SELECT count(*) FROM domain_working_slots s LEFT JOIN domain_working_slot_versions v ON v.domain=s.domain AND v.state_id=s.state_id AND v.slot_kind=s.slot_kind AND v.revision=s.revision WHERE v.revision IS NULL').fetchone()[0]==0
    assert c.execute('SELECT count(*) FROM structured_fragment_rows r LEFT JOIN structured_fragment_fts_content f ON f.id=r.fts_rowid WHERE f.id IS NULL').fetchone()[0]==0
    allowed=('cep-demo-v1','cep-private-example-v1','cep-private-scale-v1')
    note_links={document_id: note_id for note_id,document_id in c.execute('SELECT note_id,document_id FROM note_catalog')}
    for document_id,source_kind,provenance in c.execute('SELECT document_id,source_kind,provenance_json FROM structured_documents'):
        if source_kind=='cep-note':
            note_id=note_links.get(document_id)
            assert note_id and any(note_id.startswith(ns) for ns in allowed), 'UNKNOWN_NOTE_IDENTITY'
            assert document_id=='structured-note-content::'+note_id, 'BROKEN_NOTE_DOCUMENT_BINDING'
            note_origin=__import__('json').loads(provenance)
            assert note_origin.get('domainKind')=='notes' and note_origin.get('surface')=='global-notes' and note_origin.get('kind')=='CURRENT_STRUCTURED_SEMANTIC_OWNER_BASELINE', 'INVALID_NOTE_PROVENANCE'
        else:
            assert any(ns in (provenance or '') for ns in allowed), 'UNKNOWN_DOCUMENT_PROVENANCE'
    secret=re.compile(r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bAKIA[A-Z0-9]{16}\b|\bsk_live_[A-Za-z0-9]{20,}\b')
    for table,col in [('structured_revisions','content_json'),('domain_working_slots','payload_json'),('note_catalog','binding_json')]:
        for (raw,) in c.execute('SELECT '+col+' FROM '+table):
            if raw: assert not secret.search(raw), 'CREDENTIAL_PATTERN:'+table
    print('PASS SQLite fixture identity/records/revision pointers/FTS/basic credential patterns (full diagnostic scans NOT_RUN)',counts)
finally: c.close()
'@ | & py -3 - $Original $Copied $Scope
    Assert-Exit 'SQLite and privacy guards failed'

    if ($Scope -in @('Full','OwnerRemovalUI')) {
        & node (Join-Path $Root 'scripts\structural-removal-history-proof.mjs')
        Assert-Exit 'Lab/Enterprise structural removal history proof failed'
    }
    if ($Scope -eq 'Full') {
    Write-Host 'QUALIFICATION_PHASE:SPATIAL_CLIPBOARD_SESSION'
    & node (Join-Path $Root 'scripts\scenario-removal-proof.mjs')
    Assert-Exit 'Scenario structural removal proof failed'
    & node (Join-Path $Root 'scripts\writer-b-user-freedom-proof.mjs') $Copied
    Assert-Exit 'Writer B focused recovery and capacity proof failed'
    & node (Join-Path $Root 'scripts\spatial-clipboard-session-proof.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Spatial clipboard lifecycle proof failed' }
    Write-Host 'QUALIFICATION_PHASE:JS_SYNTAX'
    @'
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const files=[];
function visit(directory){
  for(const ent of fs.readdirSync(directory,{withFileTypes:true})){
    const next=path.join(directory,ent.name);
    if(ent.isDirectory())visit(next);
    else if(ent.isFile()&&(next.endsWith('.js')||next.endsWith('.mjs')))files.push(next);
  }
}
for(const root of ['dist','stack'])visit(root);
files.sort();
if(files.length<300){console.error('SYNTAX_INVENTORY_INCOMPLETE',files.length);process.exit(1);}
let next=0,active=0,completed=0;
const failures=[];
function pump(){
  while(active<4&&next<files.length){
    const file=files[next++];active++;
    const child=spawn(process.execPath,['--check',file],{stdio:['ignore','ignore','pipe'],windowsHide:true});
    let stderr='',timedOut=false,settled=false;
    const deadline=setTimeout(()=>{timedOut=true;child.kill();},15000);
    child.stderr.on('data',data=>{if(stderr.length<5000)stderr+=data.toString();});
    function finish(code,reason){
      if(settled)return;
      settled=true;clearTimeout(deadline);active--;completed++;
      if(timedOut||code!==0)failures.push({file,code,reason,stderr:stderr.slice(-1000)});
      if(completed%50===0||completed===files.length)console.log('JS_CHECK_PROGRESS',completed,'/',files.length);
      if(completed===files.length){
        for(const failure of failures.slice(0,10))console.error('JS_CHECK_FAIL',JSON.stringify(failure));
        if(failures.length){console.error('JS_CHECK_TOTAL_FAILURES',failures.length);process.exitCode=1;}
        else console.log('PASS JS syntax',files.length,'files');
      }else pump();
    }
    child.once('error',e=>finish(1,String(e)));
    child.once('close',code=>finish(code,'close'));
  }
}
pump();
'@ | & node -
    Assert-Exit 'Bounded JavaScript syntax check failed'

    Write-Host 'QUALIFICATION_PHASE:CONPTY'
    @'
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const pty=require('node-pty');
let out='';
let finished=false;
const child=pty.spawn('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command','$X="CEP_CONPTY_SESSION"; Write-Output $X'],{name:'xterm-256color',cols:100,rows:25,cwd:process.cwd(),env:process.env});
const timeout=setTimeout(()=>{if(!finished){try{child.kill();}catch{}console.error('CONPTY_TIMEOUT');process.exit(1);}},20000);
child.onData(x=>{out+=x;});
child.onExit(({exitCode})=>{finished=true;clearTimeout(timeout);if(exitCode!==0||!out.includes('CEP_CONPTY_SESSION')){console.error('CONPTY_FAILED',exitCode,out.slice(-2000));process.exit(1);}console.log('PASS native Windows ConPTY and PowerShell process output');process.exit(0);});
'@ | & node --input-type=module -
    Assert-Exit 'Native PowerShell ConPTY failure'
    }

    Write-Host 'QUALIFICATION_PHASE:API_AND_UI'
    foreach ($Port in @($ApiPort,$UiPort)) {
        if (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) {
            throw "Port $Port is already occupied"
        }
    }

    $ApiScript = Join-Path $Root 'stack\local-runtime\server.mjs'
    $UiScript = Join-Path $Root 'tools\serve.mjs'
    $Previous = @{}
    $EnvNames = @('CEP_SQLITE_PATH','CEP_LOCAL_RUNTIME_ROOT','CEP_STAGING_ROOT','CEP_LOCAL_RUNTIME_HOST','CEP_LOCAL_RUNTIME_PORT')
    foreach ($Name in $EnvNames) { $Previous[$Name] = [Environment]::GetEnvironmentVariable($Name,'Process') }
    try {
        $env:CEP_SQLITE_PATH = $Copied
        $env:CEP_LOCAL_RUNTIME_ROOT = $TemporaryRoot
        $env:CEP_STAGING_ROOT = Join-Path $TemporaryRoot 'staging'
        $env:CEP_LOCAL_RUNTIME_HOST = '127.0.0.1'
        $env:CEP_LOCAL_RUNTIME_PORT = [string]$ApiPort
        $Api = Start-Process -FilePath $NodeExe -ArgumentList @('"'+$ApiScript+'"') -WorkingDirectory $Root -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $TemporaryRoot 'api.stdout') -RedirectStandardError (Join-Path $TemporaryRoot 'api.stderr')
        $Ui = Start-Process -FilePath $NodeExe -ArgumentList @('"'+$UiScript+'"','--port',[string]$UiPort,'--host','127.0.0.1') -WorkingDirectory $Root -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $TemporaryRoot 'ui.stdout') -RedirectStandardError (Join-Path $TemporaryRoot 'ui.stderr')
        $Ready=$false
        for ($i=0; $i -lt 80; $i++) {
            if ($Api.HasExited -or $Ui.HasExited) {
                Write-Host ('API_EXITED=' + $Api.HasExited + '; UI_EXITED=' + $Ui.HasExited)
                if ($Api.HasExited) { Write-Host ('API_EXIT_CODE=' + $Api.ExitCode) }
                if ($Ui.HasExited) { Write-Host ('UI_EXIT_CODE=' + $Ui.ExitCode) }
                Show-CepRuntimeLogs -LogRoot $TemporaryRoot
                throw 'API or UI process exited before readiness'
            }
            Start-Sleep -Milliseconds 400
            try {
                $a=Invoke-RestMethod -Uri "http://127.0.0.1:$ApiPort/v1/capabilities" -TimeoutSec 2
                $u=Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$UiPort/" -TimeoutSec 2
                if ($a.ok -eq $true -and $u.StatusCode -eq 200 -and $u.Content -match '<html') { $Ready=$true; break }
            } catch { }
        }
        if (-not $Ready) {
            Show-CepRuntimeLogs -LogRoot $TemporaryRoot
            throw 'API/UI readiness failed'
        }
        $rq=Invoke-RestMethod -Uri "http://127.0.0.1:$ApiPort/v1/rq/descriptor" -TimeoutSec 10
        if ($rq.ok -ne $true) { throw 'RQ read API failed' }
        foreach ($Asset in @('startup.js','main.js','foundation/donor.css','vendor/xterm/xterm.mjs')) {
            $result=Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$UiPort/$Asset" -TimeoutSec 10
            if ($result.StatusCode -ne 200 -or $result.Content.Length -eq 0) { throw "Missing runtime asset: $Asset" }
        }
        Write-Host 'PASS API capabilities/RQ and UI HTTP/assets'

        Write-Host 'QUALIFICATION_PHASE:CHROME_CDP'
        $BrowserUrl = 'http://127.0.0.1:' + $UiPort + '/?surface=library&persistencePort=' + $ApiPort + '&sourceDocumentId=cep-private-example-v1-library-01'
        if ($Scope -eq 'OwnerResidualUI') {
            & node (Join-Path $Root 'scripts\semantic-viewport-policy-proof.mjs')
            if ($LASTEXITCODE -ne 0) { throw 'Semantic viewport policy proof failed' }
            & node (Join-Path $Root 'scripts\chrome-cdp-smoke.mjs') $BrowserUrl owner-residual-ui
            Assert-Exit 'Scoped residual proof failed'
        } elseif ($Scope -eq 'OwnerReferenceMoveUI') {
            & node (Join-Path $Root 'scripts\chrome-cdp-smoke.mjs') $BrowserUrl owner-reference-move-ui
            Assert-Exit 'Scoped Owner reference move proof failed'
        } elseif ($Scope -eq 'OwnerNotesGutterUI') {
            & node (Join-Path $Root 'scripts\chrome-cdp-smoke.mjs') $BrowserUrl owner-notes-gutter-ui
            Assert-Exit 'Scoped Owner notes gutter and viewport proof failed'
        } elseif ($Scope -eq 'OwnerCrossDocumentHistoryUI') {
            & node (Join-Path $Root 'scripts\chrome-cdp-smoke.mjs') $BrowserUrl owner-cross-document-history-ui
            Assert-Exit 'Scoped Owner cross-document history proof failed'
        } elseif ($Scope -eq 'OwnerCrossViewMoveUI') {
            & node (Join-Path $Root 'scripts\chrome-cdp-smoke.mjs') $BrowserUrl owner-cross-view-move-ui
            Assert-Exit 'Scoped Owner cross-view move proof failed'
        } elseif ($Scope -eq 'OwnerAuthoredRenameUI') {
            & node (Join-Path $Root 'scripts\chrome-cdp-smoke.mjs') $BrowserUrl owner-authored-rename-ui
            Assert-Exit 'Scoped Owner authored rename proof failed'
        } elseif ($Scope -eq 'OwnerRemovalUI') {
            & node (Join-Path $Root 'scripts\chrome-cdp-smoke.mjs') $BrowserUrl owner-removal-ui
            Assert-Exit 'Scoped Owner structural removal proof failed'
        } elseif ($Scope -eq 'OwnerMarqueeUI') {
            & node (Join-Path $Root 'scripts\chrome-cdp-smoke.mjs') $BrowserUrl owner-marquee-ui
            Assert-Exit 'Scoped Owner marquee proof failed'
        } elseif ($Scope -eq 'OwnerClipboardUI') {
            & node (Join-Path $Root 'scripts\chrome-cdp-smoke.mjs') $BrowserUrl owner-clipboard-ui
            Assert-Exit 'Scoped Owner native clipboard proof failed'
        } elseif ($Scope -eq 'OwnerSpatialClipboardUI') {
            & node (Join-Path $Root 'scripts\chrome-cdp-smoke.mjs') $BrowserUrl owner-spatial-clipboard-ui
            Assert-Exit 'Scoped Owner spatial native clipboard proof failed'
        } elseif ($Scope -eq 'OwnerTransferUI') {
            & node (Join-Path $Root 'scripts\chrome-cdp-smoke.mjs') $BrowserUrl owner-transfer-ui
            Assert-Exit 'Scoped Owner transfer UI proof failed'
        } elseif ($Scope -eq 'OwnerSpatialUI') {
            & node (Join-Path $Root 'scripts\chrome-cdp-smoke.mjs') $BrowserUrl owner-spatial-ui
            Assert-Exit 'Scoped Owner spatial UI proof failed'
        } else {
        & node (Join-Path $Root 'scripts\chrome-cdp-smoke.mjs') $BrowserUrl
        Assert-Exit 'Real Windows Chrome CDP hydrated Library DOM failed'
        Write-Host 'QUALIFICATION_PHASE:SHARED_SAVE_PERFORMANCE'
        & node --expose-gc (Join-Path $Root 'scripts\shared-save-performance-proof.mjs') $ApiPort $Copied
        if ($LASTEXITCODE -ne 0) { Show-CepRuntimeLogs -LogRoot $TemporaryRoot; Write-Host ('API_EXITED_DURING_PERF=' + $Api.HasExited); if ($Api.HasExited) { Write-Host ('API_EXIT_CODE=' + $Api.ExitCode) }; throw 'Shared large-data Save/Autosave performance proof failed' }
        }
    }
    finally {
        foreach ($Name in $EnvNames) { [Environment]::SetEnvironmentVariable($Name,$Previous[$Name],'Process') }
    }
}
finally {
    foreach ($Proc in @($Ui,$Api)) {
        if ($null -ne $Proc) {
            try { if (-not $Proc.HasExited) { Stop-Process -Id $Proc.Id -Force -ErrorAction SilentlyContinue } } catch { }
            $Proc.Dispose()
        }
    }
    Pop-Location
    if (Test-Path -LiteralPath $TemporaryRoot -PathType Container) { Remove-Item -LiteralPath $TemporaryRoot -Force -Recurse -ErrorAction Continue }
}
if ($Scope -eq 'Full') { Write-Host 'PASS WINDOWS AUTOMATED QUALIFICATION (not Product/Gate acceptance)' }
else { Write-Host ('PASS WINDOWS OWNER SCOPED QUALIFICATION: '+$Scope+' (unchanged full receipts reused; not Product/Gate acceptance)') }
