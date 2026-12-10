import subprocess
import tarfile
import tempfile
import unittest
import zipfile
from pathlib import Path

from ues.artifact_exchange import (
    BUNDLE, clone_bundle, file_digest, git, make_manifest, pack_repository, restore_artifact,
)


class ExchangeTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.repo = self.root / "repo"
        self.repo.mkdir()
        git(self.repo, "init", "-q")
        git(self.repo, "config", "user.name", "UES test")
        git(self.repo, "config", "user.email", "test@example.invalid")
        (self.repo / "notes.txt").write_text("first\n", encoding="utf-8")
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-qm", "first")
        (self.repo / "notes.txt").write_text("second\n", encoding="utf-8")
        self.binary = bytes(range(256)) * 16
        (self.repo / "fixture.bin").write_bytes(self.binary)
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-qm", "second")
        self.commit = git(self.repo, "rev-parse", "HEAD")
        self.identity = dict(repository="test/example", commit=self.commit, run_id="123", run_attempt="1")
        self.payload = self.root / "payload"
        self.payload.mkdir()
        (self.payload / "result.bin").write_bytes(self.binary)
        pack_repository(self.repo, self.payload / BUNDLE, self.commit)
        make_manifest(self.payload, **self.identity)

    def archive(self, kind="zip"):
        path = self.root / (kind + ".archive")
        if kind == "zip":
            with zipfile.ZipFile(path, "w") as data:
                for file in self.payload.iterdir():
                    data.write(file, file.name)
        else:
            with tarfile.open(path, "w:gz") as data:
                for file in self.payload.iterdir():
                    data.add(file, "./" + file.name)
        return path

    def test_zip_and_tar_roundtrip_and_offline_clone(self):
        for kind in ("zip", "tar"):
            archive = self.archive(kind)
            out = self.root / (kind + "-restored")
            result = restore_artifact(archive, out, **self.identity, digest="sha256:" + file_digest(archive))
            self.assertTrue(result["provider_digest_verified"])
            self.assertEqual((out / "result.bin").read_bytes(), self.binary)
            checkout = self.root / (kind + "-checkout")
            clone = clone_bundle(out / BUNDLE, checkout, self.commit)
            self.assertEqual(clone["reachable_commits"], 2)
            self.assertEqual((checkout / "fixture.bin").read_bytes(), self.binary)
            self.assertEqual((checkout / "notes.txt").read_bytes(), b"second\n")
            self.assertEqual(git(checkout, "rev-parse", "HEAD^{tree}"), git(self.repo, "rev-parse", "HEAD^{tree}"))

    def test_corrupted_payload_rejected(self):
        (self.payload / "result.bin").write_bytes(b"wrong")
        with self.assertRaisesRegex(ValueError, "payload digest or size mismatch"):
            restore_artifact(self.archive(), self.root / "out", **self.identity)
        self.assertFalse((self.root / "out").exists())

    def test_wrong_run_or_digest_rejected(self):
        archive = self.archive()
        with self.assertRaisesRegex(ValueError, "identity"):
            restore_artifact(archive, self.root / "out", **(self.identity | {"run_id": "456"}))
        with self.assertRaisesRegex(ValueError, "provider archive digest mismatch"):
            restore_artifact(archive, self.root / "out", **self.identity, digest="0" * 64)
        self.assertFalse((self.root / "out").exists())

    def test_extra_files_rejected(self):
        archive = self.archive()
        with zipfile.ZipFile(archive, "a") as data:
            data.writestr("extra.bin", b"extra")
        with self.assertRaisesRegex(ValueError, "manifest file set mismatch"):
            restore_artifact(archive, self.root / "out", **self.identity)
        self.assertFalse((self.root / "out").exists())

    def test_unsafe_archive_member_rejected(self):
        archive = self.archive()
        with zipfile.ZipFile(archive, "a") as data:
            data.writestr("../escaped", b"bad")
        with self.assertRaisesRegex(ValueError, "invalid archive member"):
            restore_artifact(archive, self.root / "out", **self.identity)
        self.assertFalse((self.root / "escaped").exists())

    def test_no_provider_digest_explicit(self):
        result = restore_artifact(self.archive(), self.root / "out", **self.identity)
        self.assertFalse(result["provider_digest_verified"])

    def test_wrong_checkout_and_shallow_history_rejected(self):
        with self.assertRaisesRegex(ValueError, "expected full commit"):
            pack_repository(self.repo, self.root / "other.bundle", "0" * 40)
        shallow = self.root / "shallow"
        subprocess.run(["git", "clone", "-q", "--depth=1", self.repo.as_uri(), str(shallow)], check=True)
        with self.assertRaisesRegex(ValueError, "full reachable history"):
            pack_repository(shallow, self.root / "other.bundle", self.commit)


if __name__ == "__main__":
    unittest.main()
