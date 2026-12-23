"""Exercise the gateway's default scan_private transport in three isolated containers."""
import asyncio
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import socket
import sys
import unittest
from unittest.mock import patch
from uuid import uuid4

ENGINE = Path("/run/cp-av")
PARSER = Path("/run/dossier")


def check_mount(folder, *, writable):
    # Never contact a pre-existing endpoint, even if launched on a scanner host.
    run = os.environ.get("BILLING_SOCKET_TRIAL", "")
    if (not re.fullmatch(r"cp-intake-[a-zA-Z0-9]{12}", run)
            or os.getuid() == 0 or {name for _, name in socket.if_nameindex()} != {"lo"}
            or (folder / "trial").read_text() != run
            or bool(os.statvfs(folder).f_flag & os.ST_RDONLY) == writable):
        raise RuntimeError("Private trial mounts and network isolation required")


def engine():
    check_mount(ENGINE, writable=True)
    if PARSER.exists():
        raise RuntimeError("Unexpected gateway socket mount")
    from scan_lab import ScannerLab
    lab = ScannerLab()
    if lab.official or lab.local_tcp:
        raise RuntimeError("Only the synthetic ClamAV rule is supported")
    db = Path("/tmp/definitions")
    db.mkdir()
    lab.install_definitions(db)
    config = Path("services/dossier/clamd.conf").read_text()
    config = config.replace("/var/lib/clamav", str(db)).replace("/run/dossier", str(ENGINE))
    path = Path("/tmp/clamd.conf")
    path.write_text(config)
    os.execve("/usr/sbin/clamd", ["clamd", "-F", "-c", str(path)], {"TZ": "UTC", "LC_ALL": "C"})


def validator():
    check_mount(ENGINE, writable=False)
    check_mount(PARSER, writable=True)
    import uvicorn
    from scan_lab import MARKER
    from services.dossier import scanner
    os.environ["CLAMD_SOCKET"] = str(ENGINE / "clamd.sock")
    protocol = scanner.clamd

    async def dated(command, data=b""):
        # A standalone test NDB carries no date. Only supply this missing
        # metadata, after clamd responds. All file verdicts come from clamd.
        reply = await protocol(command, data)
        if command == b"VERSION" and reply.startswith(b"ClamAV "):
            stamp = datetime.now(timezone.utc).strftime("%a %b %d %H:%M:%S %Y")
            return reply.split(b"/", 1)[0] + b"/1/" + stamp.encode("ascii")
        return reply

    if not asyncio.run(protocol(b"INSTREAM", MARKER)).endswith(b" FOUND"):
        raise RuntimeError("Synthetic test rule not active")
    with patch.object(scanner, "clamd", dated):
        uvicorn.run(scanner.app, uds=str(PARSER / "validator.sock"), log_level="error",
                    access_log=False, proxy_headers=False, ws="none", lifespan="off")


def checked_connection(pg, unrelated_root):
    """Enable TLS only on this run's temporary PostgreSQL cluster."""
    import time
    import psycopg
    from psycopg import sql
    from evidence_lab import worker_credentials
    from private_site import certificate
    from services.billing.evidence import Refusal, trial_worker_tls

    data = pg.base / "data"
    certificate(data)
    (data / "key.pem").chmod(0o600)
    login, password = worker_credentials(pg)

    def connect(root=data / "cert.pem"):
        return trial_worker_tls(pg.port, login, password, root)

    try:
        with connect():
            raise RuntimeError("Plaintext connection accepted")
    except psycopg.OperationalError:
        pass
    with (data / "postgresql.conf").open("a") as out:
        out.write("\nssl=on\nssl_cert_file='cert.pem'\nssl_key_file='key.pem'\n")
    pg.tool("pg_ctl", "-D", data, "reload")
    for _ in range(50):
        with pg.connect() as conn:
            if conn.execute("show ssl").fetchone() == ("on",):
                break
        time.sleep(.1)
    else:
        raise RuntimeError("TLS not enabled on fixture cluster")

    with connect():
        pass
    try:
        with connect(unrelated_root):
            raise RuntimeError("Untrusted server certificate accepted")
    except psycopg.OperationalError:
        pass
    with pg.connect() as admin:
        admin.execute(sql.SQL("grant pg_monitor to {}").format(sql.Identifier(login)))
    try:
        with connect():
            raise RuntimeError("Additional membership accepted")
    except Refusal as exc:
        if exc.status != 503:
            raise
    finally:
        with pg.connect() as admin:
            admin.execute(sql.SQL("revoke pg_monitor from {}").format(sql.Identifier(login)))
    with connect():
        pass
    print("PASS TLS · PostgreSQL en clair, autre certificat et rôle supplémentaire refusés", flush=True)
    return connect


def intake_trial(server, trust, browser):
    from phone_backend import _request
    from private_site import check_gate
    from scan_lab import MARKER
    from services.billing.evidence import EvidenceGateway
    from test_account_recovery import financial
    from test_auxiliary_files import png
    from test_evidence_intake import sign_in

    lab = server.backend
    owner = sign_in(lab.auth, lab.accounts[0])
    try:
        [grant] = financial(lab.rest, owner, "/pilot_access")
        [invoice] = financial(lab.rest, owner, "/invoice_list")
        financial(lab.rest, owner, "/rpc/record_action", {
            "p_entity": grant["entity_id"], "p_document": invoice["id"],
            "p_command": str(uuid4()), "p_kind": "open_case", "p_data": {"type": "dispute"}})
    finally:
        _request(lab.auth, "/logout", token=owner, data={})

    # Inspect the committed state after each response, including the first
    # failure, before the browser can ask the runner to bring the parser back.
    observations = []

    class ObservedGateway(EvidenceGateway):
        def submit(self, authorization, body):
            status, value = super().submit(authorization, body)
            with lab._pg.connect() as conn:
                count, = conn.execute("select count(*) from billing.evidence").fetchone()
            observations.append((status, count))
            return status, value

    original = png(768)
    # Test input files stay outside the web root.
    (server.site.parent / "original.png").write_bytes(original)
    (server.site.parent / "marker.png").write_bytes(original + MARKER)
    connect = checked_connection(lab._pg, server.site.parent / "cert.pem")
    server.intake = ObservedGateway(lab.rest, connect)
    check_gate(server, trust)
    browser("intake")
    if observations != [(503, 0), (200, 1), (422, 1)]:
        raise RuntimeError("Unexpected status or committed evidence count")
    with lab._pg.connect() as conn:
        [(identifier,)] = conn.execute("select id from billing.evidence").fetchall()
    print("PASS HTTPS · panne, reprise, refus du témoin, décompte en base 0 puis 1 puis 1")
    return str(identifier), original


class PrivateIntake(unittest.TestCase):
    def test_gateway_only_sees_validator(self):
        check_mount(PARSER, writable=False)
        self.assertFalse(ENGINE.exists())
        self.assertEqual(set(p.name for p in PARSER.iterdir()), {"trial", "validator.sock"})
        self.assertTrue((PARSER / "validator.sock").is_socket())
        self.assertNotIn("CLAMD_SOCKET", os.environ)
        from evidence_lab import worker_connection
        from phone_backend import start
        from scan_lab import MARKER
        from services.billing.evidence import EvidenceGateway, scan_private
        from test_account_recovery import financial
        from test_auxiliary_files import png
        from test_evidence_intake import attachment, download, sign_in

        with start() as lab:
            owner, other = (sign_in(lab.auth, account) for account in lab.accounts)
            [grant] = financial(lab.rest, owner, "/pilot_access")
            [invoice] = financial(lab.rest, owner, "/invoice_list")
            doc = {"p_entity": grant["entity_id"], "p_document": invoice["id"]}
            financial(lab.rest, owner, "/rpc/record_action", {
                **doc, "p_command": str(uuid4()), "p_kind": "open_case", "p_data": {"type": "dispute"}})
            gateway = EvidenceGateway(lab.rest, worker_connection(lab._pg))
            self.assertIs(gateway.scan, scan_private)

            def submit(payload):
                return gateway.submit("Bearer " + owner, json.dumps(payload).encode())

            original = png(768)
            for bad in (attachment(doc, original + MARKER),
                        attachment(doc, b"%PDF-incomplete", "application/pdf", "bad.pdf")):
                self.assertEqual(submit(bad), (422, {"message": "BILLING_EVIDENCE_REFUSED"}))
            clean = attachment(doc, original)
            for _ in range(2):
                self.assertEqual(submit(clean), (200, clean["p_command"]))
            self.assertTrue(download(lab.rest, owner, clean) == original)
            self.assertIsNone(download(lab.rest, other, clean))
            with lab._pg.connect() as conn:
                self.assertEqual(conn.execute("select count(*) from billing.evidence").fetchone(), (1,))


if __name__ == "__main__":
    if sys.argv[1:] == ["gateway"]:
        unittest.main(argv=[sys.argv[0]], verbosity=2)
    elif sys.argv[1:] == ["browser"]:
        check_mount(PARSER, writable=False)
        if ENGINE.exists() or {p.name for p in PARSER.iterdir()} != {"trial"}:
            raise RuntimeError("Expected validator outage and no engine access")
        from private_site import run
        run(intake_trial=intake_trial)
    elif sys.argv[1:] == ["validator"]:
        validator()
    elif sys.argv[1:] == ["clamd"]:
        engine()
    else:
        raise SystemExit("Launch with tests/billing/private_sockets.sh")
