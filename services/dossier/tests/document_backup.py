"""Exercise the actual scheduled export and offline recovery on disposable records and keys."""

import base64
import hashlib
import http.client
import json
import os
import socket
import subprocess
import sys
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from acceptance import DossierTest, ROOT, SERVICE, pdf_sample

SCRIPT = SERVICE / "backup/archive.py"
sys.path.insert(0, str(SCRIPT.parent))
import archive as archives
import source as api_source


class DocumentBackup(DossierTest):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.admin.execute((ROOT / "supabase/migrations/20261201140000_dossier_backup_export.sql").read_text())
        cls.admin.execute("create role rest_fixture login noinherit; grant anon to rest_fixture")
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            cls.rest_port = sock.getsockname()[1]
        env = dict(os.environ, PGRST_DB_URI=f"postgresql://rest_fixture@127.0.0.1:{cls.admin.info.port}/postgres",
                   PGRST_DB_ANON_ROLE="anon", PGRST_DB_SCHEMAS="public", PGRST_SERVER_HOST="127.0.0.1",
                   PGRST_SERVER_PORT=str(cls.rest_port))
        proc = subprocess.Popen(["postgrest"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        def stop():
            proc.terminate()
            proc.wait(timeout=10)
        cls.addClassCleanup(stop)
        for _ in range(100):
            try:
                with socket.create_connection(("127.0.0.1", cls.rest_port), timeout=0.1):
                    break
            except OSError:
                time.sleep(0.05)
        else:
            raise RuntimeError("The local PostgREST instance did not start")

    def test_scheduled_export_and_offline_recovery(self):
        vault = Path(self.tmp.name) / "archives"
        vault.mkdir(mode=0o700)
        keyring = Path(self.tmp.name) / "operator"
        keyring.mkdir(mode=0o700)
        priv = keyring / "test_ed25519"
        pub = keyring / "test_ed25519.pub"
        subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(priv)], check=True)
        self.req("upload", self.b)
        share = self.share(guest=True)
        old_file = base64.b64decode(self.b["file"])
        replacement = str(uuid4())
        new_file = pdf_sample(3).replace(b"startxref", b"%" + b"x" * 550000 + b"\nstartxref")
        self.req("upload", {**self.b, "previous": self.version, "request": replacement,
                             "file": base64.b64encode(new_file).decode(), "recipients": [share], "notify": []})

        stamp = (datetime.now(timezone.utc) - timedelta(days=8)).strftime("%Y%m%dT%H%M%SZ")
        expired = vault / f"dossier-{stamp}-111111111111.age"
        expired.touch()
        unrelated = vault / "unrelated.age"
        unrelated.touch()
        token = keyring / "token"
        provision = subprocess.run([sys.executable, SCRIPT.with_name("prepare_token.py"), token],
                                   capture_output=True, text=True, check=True)
        fingerprint = provision.stdout.splitlines()[-1]
        self.assertEqual(fingerprint, hashlib.sha256(token.read_bytes().strip()).hexdigest())
        keyfile = keyring / "apikey"
        keyfile.write_text("sb_publishable_fixture")
        real_class = api_source.Source

        def local_source(*args):
            instance = real_class(*args)
            instance.connection = http.client.HTTPConnection("127.0.0.1", self.rest_port, timeout=5)
            return instance

        env = {"CREDENTIALS_DIRECTORY": str(keyring), "DOSSIER_BACKUP_API_KEY_FILE": str(keyfile)}
        with patch.dict(os.environ, env), patch.object(api_source, "Source", local_source), \
                patch.object(api_source, "RPC", "/rpc/clementplane_dossier_backup"):
            with self.assertRaises(ConnectionError):
                archives.backup(vault, pub)
            self.assertFalse((vault / "last-success").exists())
            self.admin.execute("insert into dossier.backup_authorization(fingerprint) values(decode(%s,'hex'))",
                               (fingerprint,))
            self.assertFalse(self.admin.execute("""select has_schema_privilege('anon','dossier','USAGE')
                or has_table_privilege('anon','dossier.backup_authorization','SELECT')""").fetchone()[0])
            archives.backup(vault, pub)
            archive, = vault.glob("dossier-*.age")
            self.assertEqual(archive.stat().st_mode & 0o777, 0o600)
            self.assertFalse(expired.exists())
            self.assertTrue(unrelated.exists())
            marker = (vault / "last-success").stat().st_mtime_ns
            original_call = real_class.call
            def changed(instance, operation, **params):
                result = original_call(instance, operation, **params)
                if operation == "snapshot":
                    self.admin.execute("update dossier.versions set note='changed' where id=%s", (replacement,))
                return result
            with patch.object(real_class, "call", changed), self.assertRaises(ValueError):
                archives.backup(vault, pub)
            self.assertEqual((vault / "last-success").stat().st_mtime_ns, marker)
            self.assertEqual(list(vault.glob("dossier-*.age")), [archive])
            # Exercise keyset pagination and the 30-day cutoff; only the real owner can list its records.
            import protection
            for index in range(34):
                historical = str(uuid4())
                kid, encrypted = protection.seal(self.doc, historical, "application/pdf", old_file)
                age_days = 31 if index == 0 else 1
                self.admin.execute("""
                    insert into dossier.versions (id,doc_id,kind,title,expiry_mode,mime,key_id,bytes,retired_at)
                    values (%s,%s,'cv','Historical','unknown','application/pdf',%s,%s,now()-make_interval(days=>%s))
                """, (historical, self.doc, kid, encrypted, age_days))
            source = local_source(token, keyfile)
            try:
                snapshot = source.call("snapshot")
                self.assertEqual(snapshot["versions"], 35)
                first = source.call("page", as_of=snapshot["snapshot_utc"])
                second = source.call("page", as_of=snapshot["snapshot_utc"], after_version=first[-1]["version"])
                self.assertEqual((len(first), len(second)), (32, 3))
                source.headers["x-dossier-backup-token"] = "0" * 64
                with self.assertRaises(ConnectionError):
                    source.call("snapshot")
            finally:
                source.connection.close()
            self.admin.execute("delete from dossier.backup_authorization")
            with self.assertRaises(ConnectionError):
                archives.backup(vault, pub)

        records = [json.loads(row) for row in subprocess.check_output(["age", "--decrypt", "--identity", str(priv), str(archive)],
                   stderr=subprocess.DEVNULL).splitlines()]
        self.assertEqual(records[-1], {"versions": 2})
        self.assertEqual({row["version"] for row in records[1:-1]}, {self.version, replacement})
        self.assertTrue(all(row["current_version"] == replacement for row in records[1:-1]))
        self.assertEqual(records[1]["note"], self.b["note"])
        self.assertNotIn(self.b["note"].encode(), archive.read_bytes())

        env = dict(os.environ, PGPORT="1", DOSSIER_DSN="invalid")
        def recover(owner, version, name, *options, source=archive, success=True):
            output = keyring / name
            result = subprocess.run([sys.executable, SCRIPT, "recover", "--identity", priv, source, str(owner), self.doc,
                                     version, output, *options], env=env, capture_output=True)
            self.assertEqual(result.returncode == 0, success, result.stderr[-300:])
            return output

        listing = keyring / "versions.json"
        subprocess.run([sys.executable, SCRIPT, "list", "--identity", priv, archive, str(self.owner), listing],
                       check=True, env=env)
        history = json.loads(listing.read_text())
        self.assertEqual({r["version"] for r in history}, {self.version, replacement})
        self.assertTrue(all("envelope" not in r and "note" not in r for r in history))

        for version, original in ((self.version, old_file), (replacement, new_file)):
            restored = recover(self.owner, version, version)
            self.assertEqual(hashlib.sha256(restored.read_bytes()).digest(), hashlib.sha256(original).digest())
            self.assertEqual(restored.stat().st_mode & 0o777, 0o600)
        # Repeated extraction must not overwrite an existing file.
        recover(self.owner, self.version, self.version, success=False)
        self.assertFalse(recover(self.other, self.version, "wrong-owner", success=False).exists())
        envelope = recover(self.owner, self.version, "envelope", "--envelope-hex")
        self.assertEqual(bytes.fromhex(envelope.read_text()), self.admin.execute(
            "select bytes from dossier.versions where id=%s", (self.version,)).fetchone()[0])
        damaged = keyring / "truncated.age"
        damaged.write_bytes(archive.read_bytes()[:-12])
        self.assertFalse(recover(self.owner, self.version, "truncated", source=damaged, success=False).exists())


if __name__ == "__main__":
    unittest.main(defaultTest="DocumentBackup.test_scheduled_export_and_offline_recovery", verbosity=2)
