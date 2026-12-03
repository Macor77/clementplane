"""Integration fixture. Creates a fresh database on loopback, never uses a configured production DSN."""

import base64
import io
import json
import os
import re
import runpy
import socket
import subprocess
import sys
import time
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path
from threading import Barrier
from unittest.mock import patch
from urllib.parse import urlsplit
from uuid import uuid4

import httpx
import pikepdf
import psycopg
from fastapi import HTTPException
from fastapi.testclient import TestClient
from PIL import Image
from psycopg.conninfo import make_conninfo

from repair import CompatibleCopyTest  # Include the standalone PDF cases in this suite.

ROOT = Path(__file__).resolve().parents[3]
SERVICE = ROOT / "services/dossier"
sys.path.insert(0, str(SERVICE))
os.environ.update(
    DOSSIER_WEB_ORIGIN="https://client.example.invalid",
    DOSSIER_ENABLED="1",
    DOSSIER_CURRENT_KEY_ID="test",
    DOSSIER_FILE_KEYS=json.dumps({"test": base64.b64encode(os.urandom(32)).decode()}),
    DOSSIER_HMAC_KEY="fictitious-test-only-" + str(uuid4()),
    DOSSIER_MAIL_MODE="off",
    DOSSIER_AGREEMENT_SHA256="a" * 64,
)
import api
import check_connection
import core
import owner
import worker


def postgres_binaries():
    import shutil

    if shutil.which("pg_config"):
        path = Path(
            subprocess.check_output(["pg_config", "--bindir"], text=True).strip()
        )
        if (path / "initdb").is_file():
            return path
    import pgserver

    return Path(pgserver.__file__).parent / "pginstall/bin"


def pdf_sample(pages=2):
    with pikepdf.Pdf.new() as pdf:
        for _ in range(pages):
            pdf.add_blank_page()
        out = io.BytesIO()
        pdf.save(out)
        return out.getvalue()


def image_sample(fmt):
    out = io.BytesIO()
    Image.new("RGB", (40, 22), "white").save(out, fmt)
    return out.getvalue()


class PassivePdfTest(unittest.TestCase):
    def run_validator(self, edit, expected=0):
        with pikepdf.Pdf.new() as pdf:
            page = pdf.add_blank_page()
            edit(pdf, page.obj)
            output = io.BytesIO()
            pdf.save(output)
        raw = output.getvalue()
        result = subprocess.run([sys.executable, "-I", SERVICE / "validator.py"], input=raw, capture_output=True)
        self.assertEqual(result.returncode, expected)
        self.assertEqual(result.stdout, b"application/pdf\n" + raw if expected == 0 else b"")

    def test_local_opening_views(self):
        for mode, coordinates in (("/Fit", []), ("/FitH", [None]), ("/XYZ", [0, None, 1.25]),
                                  ("/FitR", [0, 0, 400, 600])):
            for action in (False, True):
                with self.subTest(mode=mode, action=action):
                    def set_view(pdf, page):
                        view = pikepdf.Array([page, pikepdf.Name(mode), *coordinates])
                        pdf.Root.OpenAction = pikepdf.Dictionary(S=pikepdf.Name.GoTo, D=view) if action else view
                    self.run_validator(set_view)

    def test_empty_form_and_existing_signature(self):
        self.run_validator(lambda pdf, page: setattr(pdf.Root, "AcroForm", pikepdf.Dictionary(Fields=[])))

        def signed_form(pdf, page):
            # Structural sample only. The validator does not authenticate the signer.
            signature = pikepdf.Dictionary(Type=pikepdf.Name.Sig, Contents=pikepdf.String(b"fixture"),
                                           ByteRange=[0, 100, 120, 10])
            widget = pdf.make_indirect(pikepdf.Dictionary(Subtype=pikepdf.Name.Widget, V=signature, Rect=[0, 0, 20, 20]))
            field = pdf.make_indirect(pikepdf.Dictionary(FT=pikepdf.Name.Sig, Kids=[widget]))
            widget.Parent = field
            page.Annots = [widget]
            pdf.Root.AcroForm = pikepdf.Dictionary(Fields=[field], SigFlags=3)
        self.run_validator(signed_form)

    def test_editable_and_unsigned_forms(self):
        for kind in (pikepdf.Name.Tx, pikepdf.Name.Sig):
            with self.subTest(kind=kind):
                def empty_field(pdf, page):
                    field = pdf.make_indirect(pikepdf.Dictionary(FT=kind, T="Champ"))
                    pdf.Root.AcroForm = pikepdf.Dictionary(Fields=[field])
                self.run_validator(empty_field, expected=11)

    @staticmethod
    def page_link(pdf, page, action):
        annotation = pdf.make_indirect(pikepdf.Dictionary(
            Type=pikepdf.Name.Annot, Subtype=pikepdf.Name.Link, Rect=[0, 0, 40, 20], A=action,
        ))
        if "/Annots" not in page:
            page.Annots = []
        page.Annots.append(annotation)

    def test_https_click_links(self):
        for shared in (False, True):
            with self.subTest(shared=shared):
                def setup(pdf, page):
                    pdf.Root.URI = pikepdf.Dictionary(Base="https://example.org/certificats/")
                    action = pikepdf.Dictionary(Type=pikepdf.Name.Action, S=pikepdf.Name.URI,
                                                URI="https://example.org:443/diplomes/?id=123#copie")
                    if shared:
                        action = pdf.make_indirect(action)
                    self.page_link(pdf, page, action)
                    self.page_link(pdf, page, action)
                self.run_validator(setup)

    def test_links_need_an_absolute_https_address(self):
        for address in ("certificat.pdf", "http://example.org/", "mailto:contact@example.org",
                        "https://nom@example.org/", "https://./"):
            with self.subTest(address=address):
                def setup(pdf, page):
                    pdf.Root.URI = pikepdf.Dictionary(Base="https://example.org/")
                    self.page_link(pdf, page, pikepdf.Dictionary(S=pikepdf.Name.URI, URI=address))
                self.run_validator(setup, expected=11)

    def test_https_action_referenced_outside_click_link(self):
        def extra_reference(pdf, page):
            action = pdf.make_indirect(pikepdf.Dictionary(S=pikepdf.Name.URI, URI="https://example.org/"))
            self.page_link(pdf, page, action)
            # A second, inert metadata reference is still outside a link's primary action.
            pdf.Root.FixtureReferences = [action]
        self.run_validator(extra_reference, expected=11)

    def test_https_link_with_follow_up_local_navigation(self):
        def chained_view(pdf, page):
            local = pikepdf.Dictionary(S=pikepdf.Name.GoTo, D=[page, pikepdf.Name.Fit])
            action = pikepdf.Dictionary(S=pikepdf.Name.URI, URI="https://example.org/", Next=local)
            self.page_link(pdf, page, action)
        self.run_validator(chained_view, expected=11)

    def test_opening_view_with_invalid_parameters(self):
        def malformed_view(pdf, page):
            pdf.Root.OpenAction = pikepdf.Array([page, pikepdf.Name.FitR, 1, 2])
        self.run_validator(malformed_view, expected=11)

    def test_orphan_widget_with_empty_form(self):
        def orphan_widget(pdf, page):
            page.Annots = [pdf.make_indirect(pikepdf.Dictionary(Subtype=pikepdf.Name.Widget, FT=pikepdf.Name.Tx))]
            pdf.Root.AcroForm = pikepdf.Dictionary(Fields=[])
        # The strict syntax check runs before the form traversal and flags
        # a page widget missing from the document's field tree.
        with self.assertWarns(pikepdf.PageCopyWarning):
            self.run_validator(orphan_widget, expected=12)


class CompatibleCopyGatewayTest(unittest.TestCase):
    def test_gateway_only_sends_identifiers_to_permission_checks(self):
        from unittest.mock import call

        doc, version, previous = (str(uuid4()) for _ in range(3))
        body = dict(doc=doc, request=version, previous=previous, intent="prepare-compatible-copy",
                    source_file="encoded-fixture", kind="cv", title="Pièce fictive", expiry_mode="unknown")
        with (
            patch("gateway.gateway_mode", return_value=True),
            patch("gateway.rpc", return_value={}) as rpc,
            patch("gateway.prepare_compatible_copy", return_value={"pages": 2}) as prepare,
            patch("gateway.seal") as seal,
        ):
            self.assertEqual(api.dispatch("upload", body, "Bearer fixture"), {"pages": 2})
            self.assertEqual(rpc.call_args_list, [
                call("portal", "upload-check", {"doc": doc, "request": version,
                     "agreement": os.environ["DOSSIER_AGREEMENT_SHA256"]}, "Bearer fixture"),
                call("portal", "edit-check", {"doc": doc, "previous": previous}, "Bearer fixture"),
            ])
            prepare.assert_called_once_with(body)
            seal.assert_not_called()
            rpc.return_value = {"id": doc}
            with self.assertRaises(HTTPException) as raised:
                api.dispatch("upload", body, "Bearer fixture")
            self.assertEqual(raised.exception.status_code, 409)
            prepare.assert_called_once()


class DossierTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        root = Path(cls.tmp.name)
        pg = postgres_binaries()
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        subprocess.run(
            [pg / "initdb", "-A", "trust", "-U", "fixture", "-D", root / "db"],
            stdout=subprocess.DEVNULL,
            check=True,
        )
        subprocess.run(
            [
                pg / "pg_ctl",
                "-D",
                root / "db",
                "-l",
                root / "postgres.log",
                "-o",
                f"-h 127.0.0.1 -p {port} -c unix_socket_directories='' -c log_min_error_statement=panic",
                "start",
            ],
            stdout=subprocess.DEVNULL,
            check=True,
        )
        cls.addClassCleanup(
            subprocess.run,
            [pg / "pg_ctl", "-D", root / "db", "-m", "immediate", "stop"],
            stdout=subprocess.DEVNULL,
        )
        cls.admin = psycopg.connect(
            host="127.0.0.1",
            port=port,
            user="fixture",
            dbname="postgres",
            autocommit=True,
        )
        cls.addClassCleanup(cls.admin.close)
        cls.admin.execute("""create role anon; create role authenticated; create role service_role;
        create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
        create table auth.sessions(id uuid,user_id uuid,not_after timestamptz);
        create table public.trainers(id uuid primary key,user_id uuid,prenom text,nom text);
        create table public.organizations(id uuid primary key,name text,status text);
        create table public.organization_members(user_id uuid,organization_id uuid,status text,role text);
        create table public.trainer_availability_contacts(trainer_id uuid,organization_id uuid,email text);
        create table public.organization_trainers(trainer_id uuid,organization_id uuid);
        create table public.platform_admins(user_id uuid);""")
        cls.admin.execute(
            next(
                (ROOT / "supabase/migrations").glob("*professional_dossier.sql")
            ).read_text()
        )
        cls.admin.execute((ROOT / "supabase/migrations/20261121173000_dossier_agreements.sql").read_text())
        cls.admin.execute((ROOT / "supabase/migrations/20261201163353_dossier_private_gateway.sql").read_text())
        cls.admin.execute((ROOT / "supabase/migrations/20261203083000_dossier_trainer_shares.sql").read_text())
        cls.admin.execute(
            "create role dossier_test_login login; grant dossier_runtime to dossier_test_login"
        )
        os.environ["DOSSIER_DSN"] = make_conninfo(
            host="127.0.0.1", port=port, user="dossier_test_login", dbname="postgres"
        )
        cls.client = TestClient(api.app)
        if os.getenv("DOSSIER_REAL_SCANNER") != "1":
            # Real parser subprocess; antivirus and scanner transport are simulated in this mode.
            def scan(body):
                raw = base64.b64decode(body["file"])
                if len(raw) > core.MAX:
                    raise HTTPException(413)
                result = subprocess.run(
                    [sys.executable, "-I", SERVICE / "validator.py"],
                    input=raw,
                    capture_output=True,
                )
                if result.returncode:
                    raise HTTPException(422)
                mime, data = result.stdout.split(b"\n", 1)
                return mime.decode(), data

            mock = patch("api.scan_file", side_effect=scan)
            mock.start()
            cls.addClassCleanup(mock.stop)

    def setUp(self):
        self.owner, self.other, self.of, self.viewer = users = [
            uuid4() for _ in range(4)
        ]
        self.org, self.org2 = uuid4(), uuid4()
        self.logins = {}
        for i, u in enumerate(users):
            sid = uuid4()
            self.admin.execute(
                "insert into auth.users values(%s,%s,now())",
                (u, f"{u}@example.invalid"),
            )
            self.admin.execute("insert into auth.sessions values(%s,%s,null)", (sid, u))
            self.logins[str(u)] = (u, sid, "aal1")
            if i < 2:
                self.admin.execute(
                    "insert into trainers values(%s,%s,'Camille','Démo')", (u, u)
                )
        for org in (self.org, self.org2):
            self.admin.execute(
                "insert into organizations values(%s,'OF fictif','active')", (org,)
            )
        for uid, org, role in [
            (self.of, self.org, "manager"),
            (self.viewer, self.org, "viewer"),
            (self.other, self.org2, "owner"),
        ]:
            self.admin.execute(
                "insert into organization_members values(%s,%s,'active',%s)",
                (uid, org, role),
            )
        self.admin.execute(
            "insert into organization_trainers values(%s,%s)", (self.owner, self.org)
        )
        mock = patch(
            "api.identity",
            side_effect=lambda token: (
                self.logins[token[7:]] if token[7:] in self.logins else self.deny()
            ),
        )
        mock.start()
        self.addCleanup(mock.stop)
        # Existing lifecycle scenarios start with a synthetic owner's recorded agreement.
        self.req("accept-agreement", {"accepted": True, "sha256": os.environ["DOSSIER_AGREEMENT_SHA256"]})
        self.doc = str(uuid4())
        self.version = str(uuid4())
        self.b = dict(
            doc=self.doc,
            request=self.version,
            kind="cv",
            title="Pièce fictive",
            note="Note personnelle fictive",
            expiry_mode="unknown",
            file=base64.b64encode(pdf_sample()).decode(),
        )

    @staticmethod
    def deny():
        raise HTTPException(401)

    def req(self, action, b=None, user=None, status=200):
        res = self.client.post(
            "/v1/" + action,
            json=b or {},
            headers={"Authorization": "Bearer " + str(user or self.owner)},
        )
        self.assertEqual(
            res.status_code,
            status,
            (action, res.text[:140] if res.status_code != 200 else "ok"),
        )
        self.assertIn("no-store", res.headers["cache-control"])
        return res

    def share(self, guest=False):
        sid = str(uuid4())
        b = {"request": sid, "docs": [self.doc]}
        b.update(
            {"email": sid + "@example.invalid"} if guest else {"org": str(self.org)}
        )
        self.req("share", b)
        self.req("share", b)
        return sid

    def simultaneous_uploads(self, first, second):
        # Release both requests together once both files have been validated.
        ready = Barrier(2, timeout=30)
        scan = api.scan_file

        def scan_and_wait(body):
            result = scan(body)
            ready.wait()
            return result

        def upload(body):
            return self.client.post(
                "/v1/upload", json=body,
                headers={"Authorization": "Bearer " + str(self.owner)},
            )

        with patch("api.scan_file", side_effect=scan_and_wait), ThreadPoolExecutor(2) as pool:
            return list(pool.map(upload, (first, second)))

    def test_two_large_documents_survive_parallel_uploads(self):
        with pikepdf.Pdf.new() as pdf:
            page = pdf.add_blank_page()
            page.Contents = pdf.make_stream((b"% harmless fixture paddingabcdefghijklmnopqr\n" * 100000))
            stream = io.BytesIO()
            pdf.save(stream, compress_streams=False)
        raw = stream.getvalue()
        self.assertTrue(4 * 1024**2 <= len(raw) <= core.MAX)
        payloads = [
            {**self.b, "doc": str(uuid4()), "request": str(uuid4()),
             "file": base64.b64encode(raw).decode(), "title": title}
            for title in ("Fichier témoin A", "Fichier témoin B")
        ]
        folder = os.environ.get("DOSSIER_VPS_PROBE_DIR")

        def wait_for_signal(name, seconds):
            deadline = time.monotonic() + seconds
            while not (Path(folder) / name).exists():
                if time.monotonic() >= deadline:
                    self.fail("Rechargement non observé dans le délai prévu")
                time.sleep(0.05)

        if folder:
            control = Path(folder)
            (control / "ready").touch()
            wait_for_signal("go", 120)
        start = Barrier(2, timeout=20)

        def deposit(body):
            start.wait()
            before = time.time()
            self.req("upload", body)
            return [before, time.time()]

        with ThreadPoolExecutor(2) as pool:
            intervals = list(pool.map(deposit, payloads))
        self.assertLess(max(span[0] for span in intervals), min(span[1] for span in intervals))
        for body in payloads:
            downloaded = self.req("file", {"doc": body["doc"], "version": body["request"], "download": True})
            self.assertEqual(downloaded.content, raw)
        if folder:
            (control / "uploads.json").write_text(json.dumps({"intervals": intervals, "bytes": len(raw)}))
            wait_for_signal("reloaded", 200)
            self.req("upload", self.b)

    def test_simultaneous_identical_deposits_store_one_version(self):
        replies = self.simultaneous_uploads(self.b, self.b)
        for reply in replies:
            self.assertEqual(reply.status_code, 200)
            self.assertEqual(reply.json()["id"], self.doc)
        versions = self.admin.execute(
            "select id from dossier.versions where doc_id=%s", (self.doc,)
        ).fetchall()
        self.assertEqual(versions, [(core.uuid(self.version),)])
        self.assertEqual([doc["id"] for doc in self.req("overview").json()["documents"]], [self.doc])

    def test_simultaneous_replacements_preserve_winner_and_notify_once(self):
        self.req("upload", self.b)
        share = self.share()
        update = {**self.b, "previous": self.version, "recipients": [share], "notify": [share]}
        choices = [
            {**update, "request": str(uuid4()), "title": title,
             "file": base64.b64encode(pdf_sample(pages)).decode()}
            for title, pages in (("Attestation A", 1), ("Attestation B", 3))
        ]
        replies = self.simultaneous_uploads(*choices)
        statuses = [reply.status_code for reply in replies]
        self.assertCountEqual(statuses, [200, 409])
        winner = choices[statuses.index(200)]
        document, = self.req("overview").json()["documents"]
        self.assertEqual((document["version_id"], document["title"]), (winner["request"], winner["title"]))
        history = self.req("history", {"doc": self.doc}).json()
        self.assertEqual([v["version_id"] for v in history], [self.version])
        target = {"doc": self.doc, "version": winner["request"], "share": share,
                  "org": str(self.org), "download": True}
        actual = self.req("file", target, self.of).content
        self.assertEqual(actual, base64.b64decode(winner["file"]))
        self.req("upload", winner)
        queued = self.admin.execute(
            "select share_id, version_id from dossier.mail where owner_id=%s and kind='replacement'",
            (self.owner,),
        ).fetchall()
        self.assertEqual(queued, [(core.uuid(share), core.uuid(winner["request"]))])

    def test_simultaneous_deposits_respect_last_available_slot(self):
        second = {**self.b, "request": str(uuid4()), "doc": str(uuid4())}
        with patch.object(owner, "MAX_DOCUMENTS", 1):
            replies = self.simultaneous_uploads(self.b, second)
        statuses = [reply.status_code for reply in replies]
        self.assertCountEqual(statuses, [200, 409])
        expected = (self.b, second)[statuses.index(200)]
        document, = self.req("overview").json()["documents"]
        self.assertEqual((document["id"], document["version_id"]), (expected["doc"], expected["request"]))

    def test_versioned_agreement_before_first_upload(self):
        current = os.environ["DOSSIER_AGREEMENT_SHA256"]
        agreement = {"accepted": True, "sha256": current}
        user = self.other
        self.assertIsNone(self.req("overview", user=user).json()["agreement"]["accepted_at"])
        with patch("api.scan_file") as scan:
            self.req("upload", self.b, user, 428)
            scan.assert_not_called()
        self.req("accept-agreement", agreement, self.of, 404)
        self.req("accept-agreement", {**agreement, "accepted": False}, user, 409)
        self.req("accept-agreement", {**agreement, "sha256": "b" * 64}, user, 409)
        self.assertIsNone(self.req("overview", user=user).json()["agreement"]["accepted_at"])
        receipt = self.req("accept-agreement", agreement, user).json()
        self.assertEqual(receipt["sha256"], current)
        self.assertTrue(receipt["accepted_at"])
        self.assertEqual(receipt, self.req("accept-agreement", agreement, user).json())
        self.assertEqual(receipt, self.req("overview", user=user).json()["agreement"])
        self.req("upload", self.b, user)
        with patch.dict(os.environ, DOSSIER_AGREEMENT_SHA256="c" * 64):
            overview = self.req("overview", user=user).json()
            self.assertEqual(len(overview["documents"]), 1)
            self.assertIsNone(overview["agreement"]["accepted_at"])
            self.req("upload", {**self.b, "doc": str(uuid4()), "request": str(uuid4())}, user, 428)
            self.req("accept-agreement", agreement, user, 409)
        with patch.dict(os.environ, DOSSIER_AGREEMENT_SHA256=""):
            self.assertIsNone(self.req("overview", user=user).json()["agreement"]["sha256"])
            self.req("accept-agreement", agreement, user, 409)
            self.req("upload", {**self.b, "doc": str(uuid4()), "request": str(uuid4())}, user, 428)
        for permission in ("UPDATE", "DELETE"):
            allowed, = self.admin.execute(
                "select has_table_privilege('dossier_test_login','dossier.agreement_acceptances',%s)",
                (permission,),
            ).fetchone()
            self.assertFalse(allowed)

    def test_upload_and_owner_controls(self):
        self.req("upload", self.b, self.of, 404)
        self.req("upload", self.b, status=200)
        self.req("upload", self.b)
        self.req(
            "upload",
            {
                **self.b,
                "doc": str(uuid4()),
                "request": str(uuid4()),
                "file": base64.b64encode(b"ordinary text").decode(),
            },
            status=422,
        )
        self.req(
            "upload",
            {
                **self.b,
                "request": str(uuid4()),
                "file": base64.b64encode(bytes(core.MAX + 100)).decode(),
            },
            status=413,
        )
        for fmt in ("JPEG", "PNG"):
            self.req(
                "upload",
                {
                    **self.b,
                    "doc": str(uuid4()),
                    "request": str(uuid4()),
                    "expiry_mode": "none",
                    "file": base64.b64encode(image_sample(fmt)).decode(),
                },
            )
        data = self.req("overview").json()
        self.assertEqual(len(data["documents"]), 3)
        self.assertEqual(data["shares"], [])
        for actor in (self.of, self.other):
            for action in ("file", "edit", "delete", "history"):
                self.req(
                    action,
                    {
                        "doc": self.doc,
                        "previous": self.version,
                        "version": self.version,
                    },
                    actor,
                    404,
                )
        self.req("accept-agreement", {"accepted": True, "sha256": os.environ["DOSSIER_AGREEMENT_SHA256"]}, self.other)
        self.req(
            "upload",
            {
                **self.b,
                "previous": self.version,
                "recipients": [],
                "request": str(uuid4()),
            },
            self.other,
            404,
        )
        self.assertFalse(self.req("overview", user=self.other).json()["documents"])
        self.admin.execute("insert into platform_admins values(%s)", (self.owner,))
        self.req("overview", status=403)
        u, s, _ = self.logins[str(self.owner)]
        self.logins[str(u)] = (u, s, "aal2")
        self.req("overview")
        self.admin.execute("delete from auth.sessions where id=%s", (s,))
        self.req("overview", status=404)

    def test_org_access_and_versions(self):
        self.req("upload", self.b)
        sid = self.share()
        sid_guest = self.share(True)
        target = {
            "org": str(self.org),
            "share": sid,
            "doc": self.doc,
            "version": self.version,
            "download": True,
        }
        self.assertEqual(
            self.req("contents", target, self.of).json()[0].get("note"), None
        )
        self.assertEqual(
            self.req("file", target, self.of).content,
            pdf_sample_bytes := base64.b64decode(self.b["file"]),
        )
        self.assertTrue(pdf_sample_bytes.startswith(b"%PDF"))
        stored = self.admin.execute(
            "select bytes from dossier.versions where id=%s", (self.version,)
        ).fetchone()[0]
        self.assertNotEqual(bytes(stored), pdf_sample_bytes)
        if os.getenv("DOSSIER_REAL_SCANNER") == "1":
            preview = self.req(
                "file", {**target, "download": False, "page": 2}, self.of
            )
            self.assertEqual(preview.headers["x-document-pages"], "2")
            self.assertTrue(preview.content.startswith(b"\xff\xd8"))
        self.req("file", target, self.viewer, 404)
        self.req("file", {**target, "org": str(self.org2)}, self.other, 404)
        self.req("history", {"doc": self.doc}, self.of, 404)
        self.req("upload", {**self.b, "doc": str(uuid4()), "request": str(uuid4())})
        self.assertEqual(len(self.req("contents", target, self.of).json()), 1)
        ver2 = str(uuid4())
        replacement = {
            **self.b,
            "previous": self.version,
            "request": ver2,
            "recipients": [sid, sid_guest],
            "notify": [sid],
        }
        self.req("upload", {**replacement, "recipients": []}, status=409)
        self.req("upload", replacement)
        self.req("upload", replacement)
        self.req("file", target, self.of, 404)
        history = self.req("history", {"doc": self.doc}).json()
        self.assertEqual([v["version_id"] for v in history], [self.version])
        self.req("file", {"doc": self.doc, "version": self.version, "download": True})
        rows = self.admin.execute(
            "select share_id from dossier.mail where owner_id=%s and kind='replacement'",
            (self.owner,),
        ).fetchall()
        self.assertEqual(rows, [(core.uuid(sid),)])
        ver3 = str(uuid4())
        self.req(
            "upload", {**replacement, "previous": ver2, "request": ver3, "notify": []}
        )
        self.admin.execute(
            "update organization_members set status='inactive' where user_id=%s",
            (self.of,),
        )
        self.req("file", {**target, "version": ver3}, self.of, 404)

    def test_org_download_after_revocation(self):
        self.req("upload", self.b)
        inbox = {"org": str(self.org)}
        self.assertEqual(self.req("inbox", inbox, self.of).json(), [])
        share_id = self.share()
        selected = {**inbox, "share": share_id}
        download = {
            **selected,
            "doc": self.doc,
            "version": self.version,
            "download": True,
        }
        self.assertEqual(len(self.req("inbox", inbox, self.of).json()), 1)
        self.assertEqual(
            self.req("file", download, self.of).content,
            base64.b64decode(self.b["file"]),
        )

        self.req("revoke", {"share": share_id})
        self.assertEqual(self.req("inbox", inbox, self.of).json(), [])
        self.req("file", download, self.of, 404)

    def test_organization_mail_opens_the_sharers_profile(self):
        self.admin.execute("update dossier.mail set state='held' where owner_id<>%s", (self.owner,))
        self.req("upload", self.b)
        share = self.share()
        # A queued job resolves the current profile, whose ID differs from the login ID.
        profile = uuid4()
        self.admin.execute("update public.trainers set id=%s,prenom=%s,nom=%s where user_id=%s",
                           (profile, "Anaïs", "Le\nGall", self.owner))
        self.admin.execute("update public.organization_trainers set trainer_id=%s where trainer_id=%s",
                           (profile, self.owner))
        mailbox = f"{self.of}@example.invalid"
        with patch.dict(os.environ, DOSSIER_MAIL_MODE="test", DOSSIER_TEST_MAILBOXES=mailbox,
                        BREVO_API_KEY="fixture"), patch("worker.httpx.post", return_value=httpx.Response(201)) as smtp:
            for kind in ("invite", "replacement", "removed-profile"):
                if kind != "invite":
                    version = str(uuid4())
                    self.req("upload", {**self.b, "previous": self.version, "request": version,
                                        "recipients": [share], "notify": [share]})
                    self.version = version
                if kind == "removed-profile":
                    self.admin.execute("delete from public.trainers where user_id=%s", (self.owner,))
                self.assertTrue(worker.process_one())
                email = smtp.call_args.kwargs["json"]
                self.assertEqual(email["to"][0]["email"], mailbox)
                self.assertNotIn(self.b["title"], email["textContent"])
                self.assertNotIn(self.b["note"], email["textContent"])
                self.assertNotIn("htmlContent", email)
                if kind == "removed-profile":
                    self.assertIn("Un formateur", email["subject"])
                    path = "/dossiers-recus"
                else:
                    self.assertEqual(email["subject"].splitlines(), [
                        "Anaïs Le Gall " + ("partage des documents avec vous" if kind == "invite"
                                            else "a remplacé un document partagé")
                    ])
                    self.assertIn("Anaïs Le Gall", email["textContent"])
                    self.assertIn("Documents partagés", email["textContent"])
                    path = f"/formateur/view/{profile}"
                self.assertEqual(email["textContent"].splitlines()[-1],
                                 f"{os.environ['DOSSIER_WEB_ORIGIN']}{path}?org={self.org}&space=organization")
                self.assertFalse(worker.process_one())

    def test_inbox_scopes_documents_to_org_and_directory_trainer(self):
        # The dossier owner uses the login ID. Profile links use the distinct trainer record ID.
        profile = uuid4()
        self.admin.execute("update public.trainers set id=%s where user_id=%s", (profile, self.owner))
        self.admin.execute("update public.organization_trainers set trainer_id=%s where trainer_id=%s", (profile,self.owner))
        self.admin.execute("insert into public.organization_trainers values(%s,%s)", (self.other,self.org))

        self.req("upload", self.b)
        # PostgreSQL JSON omits trailing zeros in fractional seconds. FastAPI keeps them.
        self.admin.execute(
            "update dossier.versions set created_at=%s where id=%s",
            ("2026-12-03T08:12:34.120340+00:00", self.version),
        )
        first = self.share()
        self.req("accept-agreement", {"accepted":True,"sha256":os.environ["DOSSIER_AGREEMENT_SHA256"]}, self.other)
        other_doc = str(uuid4())
        self.req("upload", {**self.b, "doc":other_doc, "request":str(uuid4())}, self.other)
        second = str(uuid4())
        self.req("share", {"org":str(self.org),"docs":[other_doc],"request":second}, self.other)
        mail_only = self.share(guest=True)

        org = {"org": str(self.org)}
        cards = self.req("inbox", org, self.of).json()
        self.assertEqual({(r["id"],r["trainer_id"]) for r in cards}, {(first,str(profile)),(second,str(self.other))})
        self.assertEqual({r["trainer"] for r in cards}, {"Camille Démo"})
        self.assertTrue(all("documents" not in r for r in cards))

        requested = {**org, "trainer_id": str(profile)}
        folder, = self.req("inbox", requested, self.of).json()
        self.assertEqual(folder["id"], first)
        expected = self.req("contents", {**org,"share":first}, self.of).json()
        for document in [*folder["documents"], *expected]:
            document["created_at"] = datetime.fromisoformat(document["created_at"])
        self.assertEqual(folder["documents"], expected)
        self.assertEqual({d["id"] for d in expected}, {self.doc})
        self.assertNotIn("note", expected[0])
        self.assertNotIn(mail_only, str(folder))
        self.assertEqual(self.req("inbox", {**org,"trainer_id":str(self.owner)}, self.of).json(), [])
        self.req("inbox", requested, self.viewer, 404)
        self.req("inbox", {**requested,"org":str(self.org2)}, self.of, 404)
        self.req("inbox", {**org, "trainer_id":"incorrect"}, self.of, 422)
        self.req("revoke", {"share":first})
        self.assertEqual(self.req("inbox", requested, self.of).json(), [])

    def test_guest_follows_mailed_invitation_and_code(self):
        # Only the provider transport is intercepted in the worker. Open the
        # invitation and use the code from its messages as an anonymous guest.
        self.admin.execute(
            "update dossier.mail set state='held' where owner_id<>%s", (self.owner,)
        )
        self.req("upload", self.b)
        self.req("upload", {
            **self.b, "doc": str(uuid4()), "request": str(uuid4()),
            "title": "Autre pièce privée",
        })
        allowed = self.share(guest=True)
        blocked = self.share(guest=True)
        mailbox = allowed + "@example.invalid"

        def guest(action, body, status=200):
            response = self.client.post("/v1/" + action, json=body)
            self.assertEqual(response.status_code, status, action)
            return response

        def check_message(call, subject):
            self.assertEqual(call.args, ("https://api.brevo.com/v3/smtp/email",))
            envelope = call.kwargs["json"]
            self.assertEqual(envelope["sender"]["email"], "contact@clementplane.fr")
            self.assertEqual(
                envelope["to"], [{"email": mailbox, "contactPixelTrackingConsent": False}]
            )
            self.assertTrue({"cc", "bcc", "attachment"}.isdisjoint(envelope))
            self.assertEqual(envelope["subject"], subject)
            self.assertNotIn(self.b["title"], envelope["textContent"])
            self.assertNotIn(self.b["note"], envelope["textContent"])
            return envelope["textContent"]

        settings = {
            "DOSSIER_MAIL_MODE": "test",
            "DOSSIER_TEST_MAILBOXES": mailbox,
            "BREVO_API_KEY": "fixture",
        }
        with patch.dict(os.environ, settings), patch(
            "worker.httpx.post", return_value=httpx.Response(201)
        ) as transport:
            while worker.process_one():
                pass
            self.assertEqual(transport.call_count, 1)
            invitation = check_message(
                transport.call_args, "Camille Démo partage des documents avec vous"
            )
            self.assertIn("Camille Démo vous donne accès", invitation)
            self.assertIn("code de vérification", invitation)
            url = urlsplit(invitation.splitlines()[-1])
            self.assertEqual(
                url._replace(fragment="").geturl(),
                os.environ["DOSSIER_WEB_ORIGIN"] + "/dossier-invite.html",
            )
            self.assertTrue(url.fragment)
            link = {"link": url.fragment}
            guest("guest-list", link, 403)
            guest("request-code", link)
            self.assertTrue(worker.process_one())
            self.assertFalse(worker.process_one())
            self.assertEqual(transport.call_count, 2)
            message = check_message(transport.call_args, "Votre code Clementplane")
            codes = re.findall(r"\b[0-9]{8}\b", message)
            self.assertEqual(len(codes), 1)
            self.assertNotIn(url.fragment, message)
            ticket = guest("verify-code", {**link, "code": codes[0]}).json()
            rows = guest("guest-list", ticket).json()
            self.assertEqual([row["id"] for row in rows], [self.doc])
            self.assertNotIn("note", rows[0])
            target = {**ticket, "doc": self.doc, "version": self.version, "download": True}
            self.assertEqual(
                guest("guest-file", target).content, base64.b64decode(self.b["file"])
            )
            self.req("revoke", {"share": allowed})
            guest("guest-file", target, 404)
            self.assertFalse(worker.process_one())
            self.assertEqual(transport.call_count, 2)
        blocked_job = self.admin.execute(
            "select state from dossier.mail where share_id=%s", (blocked,)
        ).fetchone()
        self.assertEqual(blocked_job, ("held",))

    def test_guest_expiration_and_revocation(self):
        self.req("upload", self.b)
        sid = self.share(True)
        link = core.invitation(sid)
        request = {"link": link}
        self.req("guest-list", request, status=403)
        self.req("request-code", request)
        self.req("request-code", request, status=429)
        nonce = self.admin.execute(
            "select nonce from dossier.challenges where share_id=%s", (sid,)
        ).fetchone()[0]
        for _ in range(5):
            self.req("verify-code", {**request, "code": "invalid"}, status=403)
        self.req("verify-code", {**request, "code": core.code(nonce)}, status=403)
        self.admin.execute(
            "update dossier.limits set started=now()-interval '2 minutes' where key=%s",
            ("otp/cooldown/" + sid,),
        )
        self.req("request-code", request)
        nonce = self.admin.execute(
            "select nonce from dossier.challenges where share_id=%s", (sid,)
        ).fetchone()[0]
        self.admin.execute(
            "update dossier.challenges set expires=now()-interval '1 second' where share_id=%s",
            (sid,),
        )
        self.req("verify-code", {**request, "code": core.code(nonce)}, status=403)
        self.admin.execute(
            "update dossier.challenges set expires=now()+interval '1 minute' where share_id=%s",
            (sid,),
        )
        ticket = self.req("verify-code", {**request, "code": core.code(nonce)}).json()
        self.assertEqual(self.req("guest-list", ticket).json()[0]["id"], self.doc)
        self.req(
            "guest-file",
            {**ticket, "doc": self.doc, "version": self.version, "download": True},
        )
        self.admin.execute(
            "update dossier.shares set ends=%s where id=%s",
            (core.today() - timedelta(days=1), sid),
        )
        self.req("guest-list", ticket, status=404)
        self.req("renew", {"share": sid, "ends": str(core.today() + timedelta(days=3))})
        self.req("guest-list", ticket, status=404)
        self.admin.execute(
            "update dossier.limits set started=now()-interval '2 minutes' where key=%s",
            ("otp/cooldown/" + sid,),
        )
        self.req("request-code", request)
        nonce = self.admin.execute(
            "select nonce from dossier.challenges where share_id=%s", (sid,)
        ).fetchone()[0]
        ticket = self.req("verify-code", {**request, "code": core.code(nonce)}).json()
        self.req("revoke", {"share": sid})
        self.req(
            "guest-file",
            {**ticket, "doc": self.doc, "version": self.version, "download": True},
            status=404,
        )

    def test_reminders_purge_and_snapshot(self):
        self.req("upload", self.b)
        docs = [self.doc, str(uuid4())]
        self.req("upload", {**self.b, "doc": docs[1], "request": str(uuid4())})
        self.req("share", {"request": str(uuid4()), "docs": docs, "org": str(self.org)})

        def sweep():
            with core.database() as db:
                worker.maintain(db)

        for offset in (30, 7, 3, -1):
            expiry = core.today() + timedelta(days=offset)
            self.req(
                "edit",
                {
                    **self.b,
                    "previous": self.version,
                    "expiry_mode": "dated",
                    "expiry": str(expiry),
                },
            )
            sweep()
            sweep()
            with core.database() as db:
                jobs = db.execute(
                    "select * from mail where owner_id=%s and kind='reminder'",
                    (self.owner,),
                ).fetchall()
                self.assertEqual(
                    sum(worker.message(db, j) is not None for j in jobs),
                    int(offset in (30, 7)),
                )
        shares = self.req("overview").json()["shares"]
        self.req(
            "file",
            {
                "org": str(self.org),
                "share": shares[0]["id"],
                "doc": self.doc,
                "version": self.version,
                "download": True,
            },
            self.of,
        )
        self.req("delete", {"doc": self.doc, "previous": self.version})
        self.assertEqual(
            self.admin.execute(
                "select count(*) from dossier.versions where doc_id=%s", (self.doc,)
            ).fetchone()[0],
            0,
        )
        self.admin.execute("delete from auth.users where id=%s", (self.owner,))
        self.assertEqual(
            self.admin.execute(
                "select count(*) from dossier.documents where owner_id=%s",
                (self.owner,),
            ).fetchone()[0],
            0,
        )

    def test_local_backup_restore_and_delete(self):
        import protection
        from psycopg import sql

        self.req("upload", self.b)
        share = self.share()
        target = {"doc": self.doc, "version": self.version, "org": str(self.org),
                  "share": share, "download": True}
        original = base64.b64decode(self.b["file"])
        self.assertEqual(self.req("file", target, self.of).content, original)
        self.req("revoke", {"share": share})
        # Standalone copy of the disposable key, kept outside the PostgreSQL dump.
        key_backup = Path(self.tmp.name) / ("fixture-key-" + uuid4().hex)
        with key_backup.open("x") as out:
            key_backup.chmod(0o600)
            out.write(os.environ["DOSSIER_FILE_KEYS"])
        self.addCleanup(key_backup.unlink, missing_ok=True)
        pg = postgres_binaries()
        port = str(self.admin.info.port)
        backup = Path(self.tmp.name) / "fixture.dump"
        subprocess.run(
            [
                pg / "pg_dump",
                "-Fc",
                "-h",
                "127.0.0.1",
                "-p",
                port,
                "-U",
                "fixture",
                "-f",
                backup,
                "postgres",
            ],
            check=True,
        )
        self.req("delete", {"doc": self.doc, "previous": self.version})
        restored_name = "restore_" + uuid4().hex[:12]
        self.admin.execute(
            sql.SQL("create database {}").format(sql.Identifier(restored_name))
        )
        subprocess.run(
            [
                pg / "pg_restore",
                "--exit-on-error",
                "-h",
                "127.0.0.1",
                "-p",
                port,
                "-U",
                "fixture",
                "-d",
                restored_name,
                backup,
            ],
            check=True,
        )
        with psycopg.connect(
            host="127.0.0.1", port=port, user="fixture", dbname=restored_name
        ) as restored:
            row = restored.execute(
                "select key_id,mime,bytes from dossier.versions where id=%s",
                (self.version,),
            ).fetchone()
            envelope = bytes(row[2])
            self.assertNotIn(original, envelope)
            with patch.dict(os.environ, DOSSIER_FILE_KEYS="{}"):
                with self.assertRaises(KeyError):
                    protection.unseal(row[0], self.doc, self.version, row[1], envelope)
                recovered_dsn = make_conninfo(os.environ["DOSSIER_DSN"], dbname=restored_name)
                with patch.dict(os.environ, DOSSIER_DSN=recovered_dsn,
                                DOSSIER_FILE_KEYS=key_backup.read_text()):
                    owner_file = {"doc": self.doc, "version": self.version, "download": True}
                    self.assertEqual(self.req("file", owner_file).content, original)
                    self.req("file", target, self.of, 404)
            restored.execute(
                "delete from dossier.documents where id=%s and owner_id=%s",
                (self.doc, self.owner),
            )
            self.assertIsNone(
                restored.execute(
                    "select id from dossier.versions where id=%s", (self.version,)
                ).fetchone()
            )
        backup.unlink()

    def test_limits_cleanup_and_worker(self):
        self.req("upload", self.b)
        extra = {**self.b, "doc": str(uuid4()), "request": str(uuid4())}
        for name in ("MAX_OWNER_BYTES", "MAX_TOTAL_BYTES", "MAX_DOCUMENTS"):
            with patch("owner." + name, 1):
                self.req("upload", extra, status=409)
        self.assertEqual(len(self.req("overview").json()["documents"]), 1)
        sid = self.share(True)
        command = {"share": sid, "request": str(uuid4())}
        self.req("resend", command)
        self.req("resend", command)
        self.req("resend", {**command, "request": str(uuid4())}, status=429)
        replacement = {
            **self.b,
            "previous": self.version,
            "request": str(uuid4()),
            "recipients": [sid],
            "notify": [],
        }
        self.req("upload", replacement)
        self.admin.execute(
            "update dossier.versions set retired_at=now()-interval '31 days' where id=%s",
            (self.version,),
        )
        self.admin.execute(
            "update dossier.events set at=now()-interval '181 days' where owner_id=%s",
            (self.owner,),
        )
        with core.database() as db:
            worker.maintain(db)
        self.assertEqual(self.req("history", {"doc": self.doc}).json(), [])
        self.assertEqual(
            self.admin.execute(
                "select count(*) from dossier.events where owner_id=%s", (self.owner,)
            ).fetchone()[0],
            0,
        )
        self.admin.execute(
            "update dossier.mail set state='held' where owner_id<>%s", (self.owner,)
        )
        sent = []

        def fake_send(job, payload):
            self.assertTrue(payload[0].endswith("@example.invalid"))
            self.assertNotIn("Note personnelle", payload[2])
            sent.append(job["id"])
            return "accepted"

        with patch("worker.deliver", side_effect=fake_send):
            while worker.process_one():
                pass
            self.assertFalse(worker.process_one())
        self.assertEqual(len(sent), 2)
        self.assertEqual(len(set(sent)), 2)
        self.assertEqual(
            self.req("overview").json()["shares"][0]["mail_state"], "accepted"
        )

    def test_expiry_catchup(self):
        self.req(
            "upload",
            {
                **self.b,
                "expiry_mode": "dated",
                "expiry": str(core.today() + timedelta(days=6)),
            },
        )
        with core.database() as db:
            worker.maintain(db)
        self.assertEqual(self.req("overview").json()["reminders"], [])
        self.admin.execute(
            "update dossier.versions set expiry_set_on=%s where id=%s",
            (core.today() - timedelta(days=40), self.version),
        )
        with core.database() as db:
            worker.maintain(db)
            worker.maintain(db)
            jobs = db.execute(
                "select * from mail where owner_id=%s and kind='reminder'",
                (self.owner,),
            ).fetchall()
            self.assertEqual([r["days_before"] for r in jobs], [7])
            self.assertIsNotNone(worker.message(db, jobs[0]))
        self.req("edit", {**self.b, "previous": self.version, "expiry_mode": "none"})
        with core.database() as db:
            self.assertIsNone(worker.message(db, jobs[0]))

    @unittest.skipUnless(
        os.getenv("DOSSIER_REAL_SCANNER") == "1", "requires a live ClamAV daemon"
    )
    def test_official_eicar_rejected_before_storage(self):
        import asyncio
        from scanner import clamd

        marker = (
            b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$"
            b"EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
        )
        verdict = asyncio.run(asyncio.wait_for(clamd(b"INSTREAM", marker), 15))
        self.assertIn(b"eicar", verdict.lower())
        self.assertTrue(verdict.endswith(b" FOUND"))
        self.req(
            "upload", {**self.b, "file": base64.b64encode(marker).decode()}, status=422
        )
        self.assertEqual(self.req("overview").json()["documents"], [])

    @unittest.skipUnless(
        os.getenv("DOSSIER_REAL_SCANNER") == "1"
        and os.getenv("DOSSIER_TEST_SIGNATURE") == "1",
        "requires isolated benign AV test signature",
    )
    def test_benign_detection(self):
        out = io.BytesIO()
        Image.new("RGB", (17, 13), "navy").save(out, "PNG")
        self.req(
            "upload",
            {**self.b, "file": base64.b64encode(out.getvalue()).decode()},
            status=422,
        )
        self.assertEqual(self.req("overview").json()["documents"], [])

    def test_pdf_refusal_details(self):
        from datetime import datetime, timezone
        import scanner

        with pikepdf.Pdf.new() as pdf:
            pdf.add_blank_page()
            protected = io.BytesIO()
            pdf.save(protected, encryption=pikepdf.Encryption(owner="fixture", user="fixture"))
            field = pikepdf.Dictionary(FT=pikepdf.Name.Tx, T="Nom")
            pdf.Root.AcroForm = pikepdf.Dictionary(Fields=[pdf.make_indirect(field)])
            form = io.BytesIO()
            pdf.save(form)

        async def scan_ok(command, data=b""):
            if command == b"VERSION":
                return datetime.now(timezone.utc).strftime("%a %b %d %H:%M:%S %Y").encode()
            return b"stream: OK"

        with (
            patch("scanner.clamd", scan_ok),
            patch("owner.scanner_client", lambda: TestClient(scanner.app)),
            patch("api.scan_file", owner.scan_file),
        ):
            for content, expected in (
                (protected.getvalue(), "chiffré"),
                (form.getvalue(), "interactif"),
                (b"%PDF-1.7\n", "structure"),
                (pdf_sample(101), "100 pages"),
            ):
                body = {**self.b, "file": base64.b64encode(content).decode()}
                error = self.req("upload", body, status=422).json()
                self.assertIn(expected, error["detail"])
                self.assertEqual("compatible_copy" in error, expected == "structure")
            self.assertEqual(self.req("overview").json()["documents"], [])

    def test_prepare_compatible_copy_and_confirm(self):
        from datetime import datetime, timezone
        import scanner

        original = re.sub(rb"startxref\s+[0-9]+", b"startxref\n0", pdf_sample())
        body = self.b.copy()
        del body["file"]
        encoded = base64.b64encode(original).decode()
        prepare = {**body, "intent": "prepare-compatible-copy", "source_file": encoded}
        scanned = []

        async def antivirus(command, data=b""):
            if command == b"VERSION":
                return datetime.now(timezone.utc).strftime("%a %b %d %H:%M:%S %Y").encode()
            self.assertEqual(command, b"INSTREAM")
            scanned.append(bytes(data))
            return b"stream: OK"

        with (
            patch("scanner.clamd", antivirus),
            patch("owner.scanner_client", lambda: TestClient(scanner.app)),
            patch("api.scan_file", owner.scan_file),
        ):
            error = self.req("upload", {**body, "file": encoded}, status=422).json()
            self.assertIs(error.get("compatible_copy"), True)
            self.req("upload", {**prepare, "file": encoded}, status=422)
            self.req("upload", {**prepare, "intent": "unknown"}, status=422)
            self.req("upload", prepare, user=self.of, status=404)
            self.req("upload", prepare, user=self.other, status=428)
            self.req("upload", {**prepare, "previous": str(uuid4())}, status=404)
            self.assertEqual(scanned, [original])

            result = self.req("upload", prepare).json()
            self.assertEqual(set(result), {"pages", "file", "preview"})
            self.assertEqual(result["pages"], 2)
            copy = base64.b64decode(result["file"], validate=True)
            with Image.open(io.BytesIO(base64.b64decode(result["preview"], validate=True))) as preview:
                self.assertEqual(preview.format, "JPEG")
                preview.verify()
            self.assertNotEqual(copy, original)
            self.assertEqual(scanned, [original, original, copy])
            self.assertEqual(self.req("overview").json()["documents"], [])
            self.assertFalse(self.admin.execute("select 1 from dossier.mail where owner_id=%s", (self.owner,)).fetchall())
            self.assertFalse(self.admin.execute("select 1 from dossier.events where owner_id=%s", (self.owner,)).fetchall())

            self.req("upload", {**body, "file": result["file"]})
            self.assertEqual(scanned, [original, original, copy, copy])
            saved = self.req("file", {"doc": self.doc, "version": self.version, "download": True})
            self.assertEqual(saved.content, copy)
            self.req("upload", prepare, status=409)
            self.assertEqual(len(scanned), 4)

    def test_copy_requires_antivirus_on_source_and_output(self):
        from datetime import datetime, timezone
        import scanner

        body = self.b.copy()
        original = base64.b64decode(body.pop("file"))
        source = re.sub(rb"startxref\s+[0-9]+", b"startxref\n0", original)
        body.update(intent="prepare-compatible-copy", source_file=base64.b64encode(source).decode())
        for scan_to_reject, verdict, status in (
            (1, b"stream: test FOUND", 422),
            (2, b"stream: test FOUND", 422),
            (2, b"stream: offline ERROR", 503),
        ):
            calls = []
            async def antivirus(command, data=b""):
                if command == b"VERSION":
                    return datetime.now(timezone.utc).strftime("%a %b %d %H:%M:%S %Y").encode()
                calls.append(bytes(data))
                return verdict if len(calls) == scan_to_reject else b"stream: OK"

            with (
                self.subTest(scan=scan_to_reject, verdict=verdict),
                patch("scanner.clamd", antivirus),
                patch("owner.scanner_client", lambda: TestClient(scanner.app)),
            ):
                result = self.req("upload", body, status=status).json()
                self.assertEqual(set(result), {"detail"})
                self.assertEqual(len(calls), scan_to_reject)
                self.assertEqual(calls[0], source)
                if scan_to_reject == 2:
                    self.assertNotEqual(calls[1], source)
                self.assertEqual(self.req("overview").json()["documents"], [])

    def test_scanner_outage_and_retry(self):
        missing_socket = str(Path(self.tmp.name) / "offline.sock")
        with (
            patch.dict(os.environ, DOSSIER_SCANNER_SOCKET=missing_socket),
            patch("api.scan_file", owner.scan_file),
        ):
            self.req("upload", self.b, status=503)
            self.assertEqual(self.req("overview").json()["documents"], [])

        self.req("upload", self.b)
        self.req("upload", self.b)
        self.assertEqual(len(self.req("overview").json()["documents"]), 1)
        share = self.share()
        target = {
            "org": str(self.org),
            "share": share,
            "doc": self.doc,
            "version": self.version,
            "download": True,
        }
        new_version = str(uuid4())
        new_bytes = image_sample("PNG")
        replacement = {
            **self.b,
            "request": new_version,
            "previous": self.version,
            "file": base64.b64encode(new_bytes).decode(),
            "recipients": [share],
            "notify": [share],
        }
        with (
            patch.dict(os.environ, DOSSIER_SCANNER_SOCKET=missing_socket),
            patch("api.scan_file", owner.scan_file),
        ):
            self.req("upload", replacement, status=503)
            self.assertEqual(
                self.req("file", target, self.of).content,
                base64.b64decode(self.b["file"]),
            )
            self.req("file", {**target, "version": new_version}, self.of, 404)
            self.assertEqual(self.req("history", {"doc": self.doc}).json(), [])
            self.assertFalse(
                self.admin.execute(
                    "select 1 from dossier.mail where owner_id=%s and kind='replacement'",
                    (self.owner,),
                ).fetchall()
            )

        self.req("upload", replacement)
        self.req("upload", replacement)
        self.req("file", target, self.of, 404)
        self.assertTrue(
            self.req(
                "file", {**target, "version": new_version}, self.of
            ).content.startswith(b"\x89PNG")
        )
        history = self.req("history", {"doc": self.doc}).json()
        self.assertEqual([v["version_id"] for v in history], [self.version])
        self.assertEqual(
            self.admin.execute(
                "select count(*) from dossier.mail where owner_id=%s and kind='replacement'",
                (self.owner,),
            ).fetchone()[0],
            1,
        )

    def test_connection_check_rejects_inherited_network_access(self):
        # Empty objects in the disposable database. Only the privilege catalog is queried.
        with self.admin.transaction(force_rollback=True), self.admin.cursor(row_factory=psycopg.rows.dict_row) as db:
            db.execute("create role clementplane_dossier_service login in role dossier_runtime")
            db.execute("create schema net")
            db.execute("create table net.queue_fixture (value text)")
            db.execute("create sequence net.counter_fixture")
            db.execute("create function net.routine_fixture() returns int language sql as 'select 1'")
            db.execute("revoke execute on function net.routine_fixture() from public")
            db.execute("grant usage on schema net to public")

            def failures():
                db.execute("set local session authorization clementplane_dossier_service")
                try:
                    return check_connection.check(db)
                finally:
                    db.execute("reset session authorization")

            self.assertEqual(failures(), [])
            for privilege in ("select(value) on net.queue_fixture", "delete on net.queue_fixture",
                              "execute on function net.routine_fixture()", "usage on sequence net.counter_fixture"):
                with self.subTest(privilege=privilege):
                    db.execute("grant " + privilege + " to public")
                    self.assertEqual(failures(), ["extension_reseau_isolee"])
                    db.execute("revoke " + privilege + " from public")
            self.assertEqual(failures(), [])

    def test_member_and_guest_origins(self):
        site = "https://www.clementplane.fr"
        pwa = "https://app.clementplane.fr"
        guest = "https://dossiers.clementplane.fr"
        trial = "https://client.example.invalid"
        origins = (site, pwa, guest, trial, "https://preview.clementplane.fr", "http://app.clementplane.fr")
        for web, members in ((site, (site, pwa)), (trial, (trial,))):
            with patch.dict(os.environ, DOSSIER_WEB_ORIGIN=web, DOSSIER_GUEST_ORIGIN=guest):
                app = runpy.run_path(str(SERVICE / "api.py"))["app"]
            with TestClient(app) as client:
                for origin in origins:
                    with self.subTest(web=web, origin=origin):
                        headers = {"Origin": origin}
                        preflight = client.options("/v1/overview", headers={
                            **headers, "Access-Control-Request-Method": "POST",
                            "Access-Control-Request-Headers": "authorization, content-type",
                        })
                        member = client.post("/v1/overview", headers=headers, json={})
                        self.assertEqual(preflight.status_code, 200 if origin in members else 400)
                        self.assertEqual(member.status_code, 401 if origin in members else 403)
                        for response in (preflight, member):
                            self.assertEqual(response.headers.get("access-control-allow-origin"),
                                             origin if origin in members else None)
                        close = client.post("/v1/guest-close", headers=headers, json={})
                        self.assertEqual(close.status_code, 200 if origin == guest else 403)
                self.assertEqual(client.post("/v1/overview", json={}).status_code, 401)
                self.assertEqual(client.post("/v1/guest-close", json={}).status_code, 200)

    def test_permissions_and_fail_closed(self):
        for role in ("anon", "authenticated", "service_role"):
            self.assertFalse(
                self.admin.execute(
                    "select has_schema_privilege(%s,'dossier','usage')", (role,)
                ).fetchone()[0]
            )
        with patch.dict(os.environ, DOSSIER_ENABLED="0"):
            for action in api.ACTIONS:
                with self.subTest(action=action):
                    self.req(action, status=404)
        self.req("overview", user="absent", status=401)
        with core.database() as db:
            db.execute("select count(*) from documents")
            with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                db.execute("select * from auth.users")
            db.rollback()


if __name__ == "__main__":
    unittest.main(verbosity=2)
