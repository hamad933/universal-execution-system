# CEP Private Release

Windows development distribution of the **Cybersecurity Education Platform (CEP)**, derived from the Owner-captured local Source working tree at `968f5c8362ed9ec65c923805796f8b16ed3e293c` (branch `writer/codex-serial`, capture 2026-12-05 01:30:42 UTC, plus two subsequent Owner-applied runtime patches). This is an incremental development snapshot, not final Product acceptance.

This repository is intentionally **product/runtime-focused**. It carries the actual UI, API, SQLite schema, Windows sidecar, native terminal source and build inputs. It excludes Codex/Controller governance and journals, old checkpoints, temporary files, internal audit packets, and obsolete tests. The retained `.github/workflows/` workflow is a release qualification tool, not a product runtime dependency.

## Supported setup

- Windows 11 and Windows PowerShell 5.1 or later.
- **Node.js 22.16.0** and npm (installed once).
- Python 3.13 / `py -3` for reproducible HTML/CSS rebuilds (not required on every start).
- `node-pty` is a native Windows package; `scripts/setup.ps1` installs it using pinned `package-lock.json` and reuses the npm cache.

From a PowerShell window at the repository root:

```powershell
.\scripts\doctor.ps1
.\scripts\setup.ps1
.\scripts\start.ps1
```

Open `http://127.0.0.1:4173`. The local CEP API listens at `http://127.0.0.1:4174`. Use `scripts\stop.ps1` or close the relevant server windows to stop. Run `scripts\verify.ps1` after starting for a basic HTTP check.

**Personal data are not stored in Git.** Setup copies `database\cep.sqlite` once to `%LOCALAPPDATA%\CEP_PRIVATE_RELEASE\cep.sqlite`. It does not overwrite that personal database on subsequent pulls or upgrades. The checked-in database is a distributable **synthetic educational fixture**: 455 sample documents, 52 sample notes, 20 note collections, and organization/navigation examples. It does not contain operational findings, access tokens, certifications, or real production outcomes. No content from the original 59-GiB operational database has been imported into this distribution.

## Build from retained source

```powershell
.\scripts\build.ps1
```

This rebuilds `dist/index.html`, the donor stylesheet and generated JavaScript from the retained, pinned donor + TypeScript files. The distribution fixture is upgraded through schema 32 by the official persistence provider, preserving its educational records. Existing personal copies upgrade through the same provider; setup does not overwrite them. Migration identity is checked by the provider. `npm run build:modules` regenerates the TypeScript/terminal outputs only.

## Windows automated qualification

The private GitHub repository contains a Windows GitHub Actions workflow (`windows-2022`) verifying full build reproducibility, SQLite integrity and foreign keys, canonical references and example provenance, `node-pty`+PowerShell startup, local API/HTTP assets and headless Chrome DOM smoke. You can also run the same checks after setting up dependencies:

```powershell
.\scripts\qualify-windows.ps1
```

These automated checks **do not** establish full headed Chrome interaction, native IME fidelity, Save/Autosave durability for every surface, UI visual parity or Product/Gate acceptance. Those still require actual Owner review on Windows with the relevant data/state and viewports.

## Source and privacy boundaries

- One local runtime uses one SQLite database selected by its explicit `CEP_SQLITE_PATH`. No source reset or migration of the original operational database is involved.
- `database/cep.sqlite` is below the 100 MB normal GitHub file limit; never commit `-wal`, `-shm`, credentials, `node_modules` or personal runtime copies.
- This is a **private development preview**; do not treat illustrative fixtures as real findings, approvals, mastery or executed labs.
