"""Rehearse the same one-statement restore on an independent PostgreSQL server."""
import base64
from contextlib import ExitStack
from hashlib import sha256
import secrets
import unittest
from unittest.mock import patch
from uuid import uuid4

import psycopg

from clean_start import fresh
from phone_backend import _auth, _request, _rest, _service_roles
from preview_install import REVALIDATION, REVALIDATION_TRIGGER, reviewed_hooks
from preview_restore import _defer_hooks, rehearsal
from test_account_recovery import financial
from test_evidence_intake import attachment, sign_in, LOCAL_SERVICES
from test_pdf_disaster_recovery import enroll


class TriggerManifestTest(unittest.TestCase):
    def test_revalidation_required_exactly_when_its_migration_is_present(self):
        base = reviewed_hooks(False)
        merged = reviewed_hooks(True)
        self.assertEqual(merged, sorted([*base, REVALIDATION_TRIGGER]))
        for present in (False, True):
            with self.subTest(present=present), patch("preview_restore.REVALIDATION") as path:
                path.is_file.return_value = present
                wrong = base if present else merged
                changed = REVALIDATION_TRIGGER.replace("BEFORE DELETE OR UPDATE", "BEFORE UPDATE")
                for hooks in (wrong, [*base, changed], [*merged, REVALIDATION_TRIGGER]):
                    with self.assertRaisesRegex(RuntimeError, "Review application hooks"):
                        _defer_hooks("\n".join(hooks))


@unittest.skipUnless(LOCAL_SERVICES, "Configurer les services locaux de recette")
class PreviewRestoreTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.copy = rehearsal()

    def install(self, conn, body):
        # Do not let a PostgreSQL error print the inline SQL or identity rows.
        try:
            conn.execute(body, prepare=False)
        except psycopg.Error as error:
            if error.diag.message_primary in ("Rehearsal inventory mismatch", "Empty rehearsal required"):
                raise RuntimeError(error.diag.message_primary) from None
            raise RuntimeError(f"Recovery failed with SQLSTATE {error.sqlstate}") from None

    def test_altered_reference_rolls_back_everything(self):
        image = self.copy
        for account in image.accounts:
            self.assertFalse(account["password"] in image.sql)
        self.assertNotIn("INSERT INTO auth.sessions", image.sql)
        self.assertNotIn("INSERT INTO auth.refresh_tokens", image.sql)
        self.assertNotIn("INSERT INTO auth.mfa_factors", image.sql)
        self.assertNotIn("disable trigger", image.sql.lower())
        # Leave the source inventory intact and alter only a restored filename.
        self.assertEqual(image.sql.count("justificatif.png"), 1)
        broken = image.sql.replace("justificatif.png", "remplacement.png")
        with fresh() as (_, conn):
            with self.assertRaisesRegex(RuntimeError, "inventory mismatch"):
                self.install(conn, broken)
            self.assertEqual(conn.execute("""
                select to_regnamespace('cp_rehearsal'),to_regnamespace('billing'),to_regrole('billing_writer'),
                       to_regrole('billing_evidence_worker'),(select count(*) from auth.users),
                       (select count(*) from auth.identities)""").fetchone(), (None,None,None,None,0,0))

    def test_assignment_after_restoration(self):
        with fresh() as (_, conn):
            self.install(conn, self.copy.sql)
            # Use the same timestamp and binary representations as the source inventory.
            conn.execute("set timezone='UTC'; set datestyle='ISO, YMD'; set bytea_output='hex'")
            self.assertFalse(conn.execute("select " + self.copy.comparison).fetchone()[0])
            with conn.transaction(force_rollback=True):
                conn.execute("set local search_path=cp_rehearsal,pg_catalog")
                owner = conn.execute("select user_id from organization_members where role='owner' limit 1").fetchone()[0]
                conn.execute("select set_config('request.jwt.claim.sub',%s,true)", (str(owner),))
                relation = conn.execute("select id from mission_formateurs where statut='affecte' limit 1").fetchone()[0]
                before = conn.execute("select count(*) from mission_response_outbox").fetchone()
                conn.execute("update mission_formateurs set statut='accepte',repondu_le=now() where id=%s", (relation,))
                if REVALIDATION.with_name("20261222075500_skip_organization_response_notifications.sql").is_file():
                    self.assertEqual(conn.execute("select count(*) from mission_response_outbox").fetchone(), before)
                if REVALIDATION.is_file():
                    self.check_revalidation(conn, relation)
                self.assertEqual(conn.execute("select count(*) from billing.documents where status='issued'").fetchone(), (2,))
                self.assertFalse(conn.execute("select 1 from billing.dispatches").fetchall())
            self.assertFalse(conn.execute("select " + self.copy.comparison).fetchone()[0])

    def check_revalidation(self, conn, relation):
        change = conn.execute("""insert into mission_change_requests(mission_id,organization_id)
            select m.id, m.organization_id from missions m join mission_formateurs mf on mf.mission_id=m.id
            where mf.id=%s returning id""", (relation,)).fetchone()[0]
        conn.execute("""insert into mission_change_request_trainers(change_request_id,mission_formateur_id,
            trainer_id,previous_status,public_response_token,public_link_created_at)
            select %s,id,formateur_id,statut,gen_random_uuid(),now() from mission_formateurs where id=%s""",
                     (change, relation))
        with self.assertRaisesRegex(psycopg.errors.RaiseException, "doit accepter les nouvelles conditions"), conn.transaction():
            conn.execute("update mission_formateurs set statut='affecte' where id=%s", (relation,))
        conn.execute("update mission_formateurs set statut='desiste' where id=%s", (relation,))
        self.assertEqual(conn.execute("""select r.status,t.response_status,t.public_response_token,t.public_link_created_at
            from mission_change_requests r join mission_change_request_trainers t on r.id=t.change_request_id
            where r.id=%s""", (change,)).fetchone(), ("applied", "cancelled", None, None))

    def test_closed_reconnect_authorize_and_suspend(self):
        image = self.copy
        ids = image.files
        scope = {"p_entity": ids["entity"]}
        doc = {**scope, "p_document": ids["document"]}
        item = {**scope, "p_id": ids["evidence"]}
        with fresh() as (target, conn), ExitStack() as stack:
            self.install(conn, image.sql)
            with self.assertRaisesRegex(RuntimeError, "Empty rehearsal required"):
                self.install(conn, image.sql)
            auth_password, rest_password = _service_roles(target)
            jwt = secrets.token_urlsafe(48)
            auth = _auth(stack, target, auth_password, jwt, signup=False)
            owner, other = (sign_in(auth, account) for account in image.accounts)
            api = _rest(stack, target, rest_password, jwt, owner, expected_numbers=())

            def closed(token):
                self.assertEqual(financial(api, token, "/invoice_list"), [])
                self.assertIsNone(financial(api, token, "/rpc/fetch_evidence", item))
                self.assertIsNone(financial(api, token, "/rpc/document", doc))
                with self.assertRaisesRegex(RuntimeError, r"HTTP 403$"):
                    financial(api, token, "/rpc/document_pdf", doc)

            closed(owner)
            closed(other)
            conn.execute("update billing.pilot_control set enabled=true")
            closed(other)
            self.assertEqual(financial(api, owner, "/rpc/series_preview", scope)["next_number"], "QA-0003")
            pdf = financial(api, owner, "/rpc/document_pdf", doc)
            self.assertEqual(pdf["number"], "QA-0002")
            self.assertEqual(sha256(base64.b64decode(pdf["base64"])).hexdigest(), ids["pdf_sha256"])
            data = base64.b64decode(financial(api, owner, "/rpc/fetch_evidence", item))
            self.assertEqual(sha256(data).hexdigest(), ids["evidence_sha256"])
            command = attachment(doc, data, command=str(uuid4()))
            with self.assertRaisesRegex(RuntimeError, r"HTTP (403|404)$"):
                financial(api, owner, "/rpc/store_evidence", command)
            conn.execute("update billing.pilot_control set enabled=false")
            closed(owner)
            for token in (owner, other):
                _request(auth, "/logout", data={}, token=token)
            with conn.transaction():
                conn.execute("set local time zone 'UTC'; set local datestyle='ISO, YMD'; set local bytea_output='hex'")
                self.assertFalse(conn.execute("select " + image.comparison).fetchone()[0])
            self.assertEqual(conn.execute("""
                select (select count(*) from billing.pdf_jobs),(select count(*) from auth.sessions),
                       (select count(*) from billing.dispatches),(select count(*) from cp_rehearsal.email_logs)
                """).fetchone(), (0,0,0,0))

    def test_second_factor_and_suspension_mid_export(self):
        image = self.copy
        ids = image.files
        scope = {"p_entity": ids["entity"]}
        with fresh() as (target, conn), ExitStack() as stack:
            self.install(conn, image.sql)
            auth_password, rest_password = _service_roles(target)
            jwt = secrets.token_urlsafe(48)
            auth = _auth(stack, target, auth_password, jwt, signup=False)
            owner, other = (sign_in(auth, account) for account in image.accounts)
            api = _rest(stack, target, rest_password, jwt, owner, expected_numbers=())
            conn.execute("update billing.pilot_control set enabled=true")
            with self.assertRaisesRegex(RuntimeError, r"HTTP 403$"):
                financial(api, owner, "/rpc/export_begin", scope)
            owner = enroll(auth, owner)
            ticket = financial(api, owner, "/rpc/export_begin", scope)
            bundle = ticket["bundle"]
            parts = []
            for name, key, digest in (("archives", "document", "archive_sha256"),
                                      ("pdf_copies", "document", "pdf_sha256"),
                                      ("evidence", "evidence", "evidence_sha256")):
                [ref] = [row["base64"] for row in bundle[name] if row["document_id"] == ids["document"]]
                self.assertEqual((ref["id"], ref["sha256"]), (ids[key], ids[digest]))
                parts.append({"section": name, "id": ids[key], "offset": 0, "length": ref["bytes"],
                              "sha256": ids[digest]})
            query = {**scope, "p_export": ticket["export_id"], "p_items": parts}
            page = financial(api, owner, "/rpc/export_page", query)
            self.assertEqual(len(page["items"]), len(parts))
            for request, item in zip(parts, page["items"], strict=True):
                self.assertEqual((item["id"], item["section"]), (request["id"], request["section"]))
                self.assertEqual(sha256(base64.b64decode(item["base64"])).hexdigest(), request["sha256"])
            with self.assertRaisesRegex(RuntimeError, r"HTTP 403$"):
                financial(api, other, "/rpc/export_page", query)
            conn.execute("update billing.pilot_control set enabled=false")
            with self.assertRaisesRegex(RuntimeError, r"HTTP 403$"):
                financial(api, owner, "/rpc/export_page", query)
            self.assertEqual(conn.execute("select count(*) from billing.export_log").fetchone(), (1,))
