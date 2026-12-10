"""Repository-native export and verified offline restoration of run artifacts."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import tarfile
import tempfile
import zipfile
from pathlib import Path, PurePosixPath

SCHEMA = "ues.artifact-exchange.v1"
MANIFEST = "manifest.json"
BUNDLE = "repository.bundle"


def file_digest(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def git(repo: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(repo), *args], check=True,
                          text=True, stdout=subprocess.PIPE).stdout.strip()


def pack_repository(repo: Path, destination: Path, commit: str) -> None:
    if not re.fullmatch(r"[0-9a-f]{40}", commit) or git(repo, "rev-parse", "HEAD") != commit:
        raise ValueError("checkout does not match the expected full commit SHA")
    if git(repo, "rev-parse", "--is-shallow-repository") != "false":
        raise ValueError("full reachable history is required; fetch-depth must be 0")
    if destination.exists():
        raise FileExistsError(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    git(repo, "bundle", "create", str(destination.resolve()), "HEAD")
    git(repo, "bundle", "verify", str(destination.resolve()))
    if git(repo, "bundle", "list-heads", str(destination.resolve()), "HEAD") != f"{commit} HEAD":
        raise ValueError("bundle does not advertise the expected commit")


def make_manifest(root: Path, *, repository: str, commit: str, run_id: str,
                  run_attempt: str) -> dict:
    files = {}
    for path in sorted(root.rglob("*")):
        if path.is_symlink():
            raise ValueError(f"artifact member is a symbolic link: {path.name}")
        if path.is_file() and path != root / MANIFEST:
            name = path.relative_to(root).as_posix()
            files[name] = {"size": path.stat().st_size, "sha256": file_digest(path)}
    result = {"schema": SCHEMA, "repository": repository, "commit": commit,
              "run_id": str(run_id), "run_attempt": str(run_attempt), "files": files}
    (root / MANIFEST).write_text(json.dumps(result, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return result


def member_name(name: str) -> str:
    # Normalize a tar member's optional leading ./, without changing its payload.
    while name.startswith("./"):
        name = name[2:]
    parts = name.split("/")
    if not name or name.startswith("/") or "\\" in name or any(p in ("", ".", "..") or ":" in p for p in parts):
        raise ValueError(f"invalid archive member name: {name!r}")
    return PurePosixPath(name).as_posix()


def _unpack(archive: Path, root: Path) -> None:
    seen = set()

    def write(name, source):
        name = member_name(name)
        if name in seen:
            raise ValueError(f"duplicate archive member: {name}")
        seen.add(name)
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("xb") as target:
            shutil.copyfileobj(source, target)

    if zipfile.is_zipfile(archive):
        with zipfile.ZipFile(archive) as data:
            for item in data.infolist():
                if not item.is_dir():
                    mode = (item.external_attr >> 16) & 0o170000
                    if mode not in (0, 0o100000):
                        raise ValueError("non-regular ZIP member")
                    with data.open(item) as source:
                        write(item.filename, source)
    elif tarfile.is_tarfile(archive):
        with tarfile.open(archive, "r:*") as data:
            for item in data:
                if item.isdir():
                    continue
                if not item.isfile():
                    raise ValueError("non-regular TAR member")
                with data.extractfile(item) as source:
                    write(item.name, source)
    else:
        raise ValueError("unrecognized artifact archive format")


def restore_artifact(archive: Path, destination: Path, *, repository: str, commit: str,
                     run_id: str, run_attempt: str, digest: str | None = None) -> dict:
    actual_digest = file_digest(archive)
    if digest is not None and actual_digest != digest.removeprefix("sha256:").lower():
        raise ValueError("provider archive digest mismatch")
    if destination.exists():
        raise FileExistsError(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination.parent) as temporary:
        root = Path(temporary) / "payload"
        root.mkdir()
        _unpack(archive, root)
        manifest = json.loads((root / MANIFEST).read_text(encoding="utf-8"))
        expected = {"schema": SCHEMA, "repository": repository, "commit": commit,
                    "run_id": str(run_id), "run_attempt": str(run_attempt)}
        if any(manifest.get(key) != value for key, value in expected.items()):
            raise ValueError("artifact identity does not match provider run")
        files = manifest["files"]
        actual = {p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()} - {MANIFEST}
        if not isinstance(files, dict) or set(files) != actual:
            raise ValueError("manifest file set mismatch")
        for name, details in files.items():
            path = root / member_name(name)
            if path.stat().st_size != details["size"] or file_digest(path) != details["sha256"]:
                raise ValueError(f"payload digest or size mismatch: {name}")
        root.rename(destination)
    return {"manifest": manifest, "archive_sha256": actual_digest,
            "provider_digest_verified": digest is not None}


def clone_bundle(bundle: Path, destination: Path, commit: str) -> dict:
    if destination.exists():
        raise FileExistsError(destination)
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("full commit SHA required")
    subprocess.run(["git", "clone", "--no-checkout", "--", str(bundle.resolve()), str(destination)], check=True)
    git(destination, "checkout", "--detach", commit)
    git(destination, "fsck", "--full")
    if git(destination, "rev-parse", "HEAD") != commit or git(destination, "rev-parse", "--is-shallow-repository") != "false":
        raise ValueError("restored Git state mismatch")
    return {"commit": commit, "reachable_commits": int(git(destination, "rev-list", "--count", "HEAD"))}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    pack = commands.add_parser("pack")
    pack.add_argument("--repo", type=Path, required=True)
    pack.add_argument("--output", type=Path, required=True)
    restore = commands.add_parser("restore")
    restore.add_argument("--archive", type=Path, required=True)
    restore.add_argument("--output", type=Path, required=True)
    restore.add_argument("--digest")
    clone = commands.add_parser("clone")
    clone.add_argument("--bundle", type=Path, required=True)
    clone.add_argument("--output", type=Path, required=True)
    for command in (pack, restore, clone):
        command.add_argument("--commit", required=True)
    for command in (pack, restore):
        command.add_argument("--repository", required=True)
        command.add_argument("--run-id", required=True)
        command.add_argument("--run-attempt", required=True)
    args = parser.parse_args()
    if args.command == "pack":
        pack_repository(args.repo, args.output / BUNDLE, args.commit)
        result = make_manifest(args.output, repository=args.repository, commit=args.commit,
                               run_id=args.run_id, run_attempt=args.run_attempt)
    elif args.command == "restore":
        result = restore_artifact(args.archive, args.output, repository=args.repository,
                                  commit=args.commit, run_id=args.run_id, run_attempt=args.run_attempt,
                                  digest=args.digest)
    else:
        result = clone_bundle(args.bundle, args.output, args.commit)
    print(json.dumps(result, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
