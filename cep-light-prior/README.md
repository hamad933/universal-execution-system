# CEP Private Release - lightweight distribution

This independently rooted branch mirrors the product files of qualified main snapshots. It contains a compact, provider-initialized SQLite template without demo documents, notes, collections, saved states, or test records. Required migration receipts and control rows remain. The full test fixture and Windows qualification workflow remain on main.

## Windows setup

Use the existing Node.js 22.16.0, Git, and Windows PowerShell installation.

    .\scripts\doctor.ps1
    .\scripts\setup.ps1
    .\scripts\start.ps1

UI: http://127.0.0.1:4173. API: http://127.0.0.1:4174. Run scripts\stop.ps1 before updating. Setup installs database\cep.sqlite only if %LOCALAPPDATA%\CEP_PRIVATE_RELEASE\cep.sqlite does not exist; it never replaces the personal database. Existing personal copies migrate through the official provider. Never commit personal data or WAL/SHM files.

## Lightweight clone and refresh

    git clone --single-branch --branch release-light --no-tags https://github.com/hamad933/CEP_PRIVATE_RELEASE.git
    git pull --ff-only

For an initial shallow clone add --depth=1. Do not merge main, fetch all branches, or run full-fixture qualification against this empty seed. The main qualification remains authoritative. The exact mirrored main SHA, seed digest and schema are recorded in .release-light.json.
