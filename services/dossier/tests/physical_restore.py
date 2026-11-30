"""Restore a verified PostgreSQL 17 physical backup of a disposable document dossier."""
import base64
import os
import socket
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import psycopg
from psycopg.conninfo import make_conninfo

from acceptance import DossierTest, core, pdf_sample, postgres_binaries, worker


class PhysicalRestore(DossierTest):
    def test_restore_before_revocation_and_deletion(self):
        self.assertEqual(self.admin.info.server_version // 10000, 17)
        original = base64.b64decode(self.b["file"])
        self.req("upload", self.b)
        deleted = dict(self.b, doc=str(uuid4()), request=str(uuid4()),
                       file=base64.b64encode(pdf_sample(1)).decode())
        self.req("upload", deleted)
        org_share = self.share()
        guest_share = self.share(guest=True)
        link = {"link": core.invitation(guest_share)}
        self.req("request-code", link)
        nonce = self.admin.execute(
            "select nonce from dossier.challenges where share_id=%s", (guest_share,)
        ).fetchone()[0]
        guest_session = self.req("verify-code", {**link, "code": core.code(nonce)}).json()
        target = {"doc": self.doc, "version": self.version, "download": True}
        org_target = {**target, "org": str(self.org), "share": org_share}
        self.assertEqual(self.req("file", org_target, self.of).content, original)
        self.assertEqual(self.req("guest-file", {**guest_session, **target}).content, original)

        pg = postgres_binaries()
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            # The production key archive is never opened. This copy contains only fixture keys.
            key_copy = root / "fixture-keys"
            key_copy.write_text(os.environ["DOSSIER_FILE_KEYS"])
            key_copy.chmod(0o600)
            snapshot = root / "restore"
            subprocess.run([pg / "pg_basebackup", "-h", "127.0.0.1", "-p", str(self.admin.info.port),
                            "-U", "fixture", "-D", snapshot, "--checkpoint=fast", "--wal-method=stream",
                            "--manifest-checksums=SHA256", "--no-password"], check=True)
            subprocess.run([pg / "pg_verifybackup", snapshot], check=True)

            # These operations occur after the recovery point. Keep the deletion identity off the clone.
            self.req("revoke", {"share": org_share})
            self.req("revoke", {"share": guest_share})
            self.req("delete", {"doc": deleted["doc"], "previous": deleted["request"]})
            self.req("guest-list", guest_session, status=404)
            with socket.socket() as sock:
                sock.bind(("127.0.0.1", 0))
                port = sock.getsockname()[1]
            options = f"-h 127.0.0.1 -p {port} -c unix_socket_directories='' -c log_min_error_statement=panic"
            subprocess.run([pg / "pg_ctl", "-D", snapshot, "-l", root / "clone.log", "-o", options,
                            "-w", "start"], check=True)
            try:
                with psycopg.connect(host="127.0.0.1", port=port, user="fixture", dbname="postgres") as clone:
                    self.assertEqual(clone.execute("show data_directory").fetchone()[0], str(snapshot))
                    self.assertEqual(clone.execute("select count(*) from dossier.shares where revoked_at is null").fetchone()[0], 2)
                    self.assertEqual(clone.execute("select count(*) from dossier.sessions").fetchone()[0], 1)
                    self.assertGreater(clone.execute("select count(*) from dossier.mail where state='queued'").fetchone()[0], 0)
                    # Reconcile this fixture's known post-backup deletion and invalidate all restored grants before API use.
                    self.assertEqual(clone.execute("delete from dossier.documents where owner_id=%s and id=%s",
                                                   (self.owner, deleted["doc"])).rowcount, 1)
                    clone.execute("update dossier.shares set revoked_at=now() where revoked_at is null")
                    clone.execute("delete from dossier.sessions")
                    clone.execute("delete from dossier.challenges")
                    clone.execute("delete from dossier.mail")
                    self.assertEqual(clone.execute("select count(*) from dossier.versions where doc_id=%s",
                                                   (deleted["doc"],)).fetchone()[0], 0)
                dsn = make_conninfo(host="127.0.0.1", port=port, user="dossier_test_login", dbname="postgres")
                with patch.dict(os.environ, DOSSIER_DSN=dsn, DOSSIER_FILE_KEYS=key_copy.read_text(),
                                DOSSIER_MAIL_MODE="off"):
                    self.assertEqual(self.req("file", target).content, original)
                    self.req("file", org_target, self.of, 404)
                    self.req("guest-list", guest_session, status=404)
                    self.req("request-code", link, status=404)
                    self.req("file", {"doc": deleted["doc"], "version": deleted["request"], "download": True}, status=404)
                    self.assertFalse(worker.process_one())
            finally:
                subprocess.run([pg / "pg_ctl", "-D", snapshot, "-m", "fast", "-w", "stop"], check=True)


if __name__ == "__main__":
    unittest.main(defaultTest="PhysicalRestore.test_restore_before_revocation_and_deletion", verbosity=2)
