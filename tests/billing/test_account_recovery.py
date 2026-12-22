"""Recover the disposable phone lab after the entire original cluster is gone."""
import base64
from contextlib import ExitStack, closing
from datetime import date, timedelta
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
from tempfile import TemporaryDirectory
import time
import unittest

from cryptography.exceptions import InvalidTag
from psycopg import sql

from cluster import Cluster
from recovery_inventory import inventory
from phone_backend import _auth, _request, _rest, start
from services.billing.fixture_vault import FixtureVault
from test_replay import restore_snapshot, snapshot


# Keep the schema and permanent identities. Never resume pre-outage sessions,
# in-flight authorization flows or unconsumed verification challenges.
TRANSIENT = (
    "auth.sessions", "auth.refresh_tokens", "auth.mfa_amr_claims", "auth.mfa_challenges",
    "auth.one_time_tokens", "auth.flow_state", "auth.saml_relay_states", "auth.webauthn_challenges",
    "auth.oauth_authorizations", "auth.oauth_client_states",
)


def verify_factor(auth, session, factor, previous=None):
    """Simulated authenticator holds only the original enrollment, outside the backup."""
    if previous is not None:
        # A fresh time step avoids a replay of the enrollment code.
        delay = (previous + 1) * 30 + .25 - time.time()
        if 0 < delay <= 31:
            time.sleep(delay)
    endpoint = "/factors/" + factor["id"]
    challenge = _request(auth, endpoint + "/challenge", data={}, token=session)["id"]
    step = int(time.time()) // 30
    if previous is not None and step <= previous:
        raise RuntimeError("The authenticator clock did not advance")
    secret = factor["totp"]["secret"]
    seed = base64.b32decode(secret + "=" * (-len(secret) % 8))
    digest = hmac.new(seed, step.to_bytes(8, "big"), hashlib.sha1).digest()
    offset = digest[-1] & 15
    value = int.from_bytes(digest[offset:offset+4], "big") & 0x7fffffff
    result = _request(auth, endpoint + "/verify", token=session,
                      data={"challenge_id": challenge, "code": f"{value % 1000000:06d}"})
    return result, step


def financial(api, token, path, body=None):
    return _request(api, path, token=token, data=body, schema="billing_api")


@unittest.skipUnless(os.environ.get("BILLING_TEST_GOTRUE") and os.environ.get("BILLING_TEST_POSTGREST"),
                     "Configurer GoTrue et PostgREST de recette")
class AccountRecoveryTest(unittest.TestCase):
    def test_loss_of_server_and_sign_in_with_original_accounts(self):
        with TemporaryDirectory() as external:
            path = Path(external) / "sealed.sqlite"
            key = os.urandom(32)
            with start() as lab:
                original = lab._pg.base
                accounts = list(lab.accounts)
                first, sam = [_request(lab.auth, "/token?grant_type=password", data=a) for a in accounts]
                factor = _request(lab.auth, "/factors", token=first["access_token"],
                                  data={"factor_type": "totp", "friendly_name": "Essai de reprise"})
                alex, step = verify_factor(lab.auth, first["access_token"], factor)
                owner = alex["access_token"]
                [grant] = financial(lab.rest, owner, "/pilot_access")
                entity = {"p_entity": grant["entity_id"]}
                [invoice] = financial(lab.rest, owner, "/invoice_list")
                document = {**entity, "p_document": invoice["id"]}
                before = financial(lab.rest, owner, "/rpc/document", document)["snapshot"]
                ticket = financial(lab.rest, owner, "/rpc/export_begin", entity)
                # The snapshot is taken while both sessions and a challenge are still active.
                _request(lab.auth, "/factors/" + factor["id"] + "/challenge", data={}, token=owner)
                with lab._pg.connect() as conn:
                    self.assertTrue(conn.execute("""
                        select (select count(distinct user_id) from auth.sessions)=2
                           and exists(select from auth.refresh_tokens where not revoked)
                           and exists(select from auth.mfa_challenges where verified_at is null)
                    """).fetchone()[0])
                baseline = inventory(lab._pg)
                self.assertEqual(sum(schema == "public" for schema, _ in baseline), 44)
                self.assertEqual(sum(schema == "billing" for schema, _ in baseline), 34)
                self.assertEqual(baseline["billing", "export_log"][0], 1)
                with closing(FixtureVault(path, key)) as vault:
                    vault.archive("lab", "recovery", date.today(), snapshot(lab._pg, *TRANSIENT))

            self.assertFalse(original.exists())
            with closing(FixtureVault(path, os.urandom(32))) as wrong, self.assertRaises(InvalidTag):
                wrong.restore("lab", "recovery")
            with closing(FixtureVault(path, key)) as vault:
                # A damaged copy is rejected before pg_restore receives any input.
                with self.assertRaises(InvalidTag), vault.transaction():
                    vault.db.execute("update copies set ciphertext=randomblob(32)")
                    vault.restore("lab", "recovery")
                target = Cluster()
                self.addCleanup(target.close)
                target.start()
                _, auth_password = restore_snapshot(target, vault.restore("lab", "recovery"))

        self.assertTrue(baseline == inventory(target), "A restored application table differs")
        rest_password, jwt = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
        with target.connect() as conn:
            for table in TRANSIENT:
                check = sql.SQL("select exists(select from {})").format(sql.Identifier(*table.split(".")))
                self.assertFalse(conn.execute(check).fetchone()[0], table)
            self.assertEqual(conn.execute("""
                select (select count(*) from auth.users), (select count(*) from auth.identities),
                       (select count(*) from auth.mfa_factors where status='verified'),
                       (select count(*) from billing.export_log)
            """).fetchone(), (3, 2, 1, 1))
            conn.execute(sql.SQL("create role billing_phone_api login noinherit password {}")
                         .format(sql.Literal(rest_password)))
            conn.execute("grant anon, authenticated to billing_phone_api")

        with ExitStack() as stack:
            auth = _auth(stack, target, auth_password, jwt, signup=False)
            self.assertTrue(_request(auth, "/settings")["disable_signup"])
            for old in (alex, sam):
                with self.assertRaisesRegex(RuntimeError, r"HTTP (401|403)$"):
                    _request(auth, "/user", token=old["access_token"])
                with self.assertRaisesRegex(RuntimeError, r"HTTP 400$"):
                    _request(auth, "/token?grant_type=refresh_token", data={"refresh_token": old["refresh_token"]})
            restored = [_request(auth, "/token?grant_type=password", data=a) for a in accounts]
            for new, old in zip(restored, (alex, sam)):
                self.assertEqual(new["user"]["id"], old["user"]["id"])
            one, other = (s["access_token"] for s in restored)
            api = _rest(stack, target, rest_password, jwt, one)
            for old in (alex, sam):
                with self.assertRaisesRegex(RuntimeError, r"HTTP 401$"):
                    financial(api, old["access_token"], "/invoice_list")
            self.assertEqual(financial(api, one, "/pilot_access"), [grant])
            self.assertEqual(financial(api, one, "/invoice_list"), [invoice])
            self.assertEqual(financial(api, one, "/rpc/series_preview", entity)["next_number"], "QA-0002")
            after = financial(api, one, "/rpc/document", document)["snapshot"]
            self.assertEqual(before, after)
            self.assertEqual((after["number"], after["amounts"]["gross"]), ("QA-0001", 480))
            missions = financial(api, one, "/rpc/mission_options_for_invoice", entity)
            self.assertEqual(sorted((m["price"], m["billing_state"]) for m in missions),
                             [(120, "final"), (280, "final")])
            self.assertEqual({m["mission_id"] for m in missions}, {m["id"] for m in after["missions"]})
            for path, body in (("/pilot_access", None), ("/invoice_list", None),
                               ("/rpc/mission_options_for_invoice", entity)):
                self.assertEqual(financial(api, other, path, body), [])
            self.assertIsNone(financial(api, other, "/rpc/document", document))
            dates = {"p_start_day": str(date.today() - timedelta(days=7)),
                     "p_end_day": str(date.today() + timedelta(days=1))}
            agenda = "/rpc/get_my_trainer_commitments_with_mission"
            self.assertEqual(len(_request(api, agenda, data=dates, token=one)), 3)
            self.assertEqual(_request(api, agenda, data=dates, token=other), [])
            with self.assertRaisesRegex(RuntimeError, r"HTTP 403$"):
                financial(api, one, "/rpc/export_begin", entity)
            [existing] = _request(auth, "/user", token=one)["factors"]
            self.assertEqual((existing["id"], existing["status"]), (factor["id"], "verified"))
            verified, _ = verify_factor(auth, one, factor, previous=step)
            owner = verified["access_token"]
            with self.assertRaisesRegex(RuntimeError, r"HTTP 403$"):
                financial(api, owner, "/rpc/export_page", {**entity, "p_export": ticket["export_id"], "p_items": []})
            fresh = financial(api, owner, "/rpc/export_begin", entity)
            self.assertNotEqual(fresh["export_id"], ticket["export_id"])
            [archive] = fresh["bundle"]["archives"]
            ref = archive["base64"]
            page = {**entity, "p_export": fresh["export_id"], "p_items": [
                {"section": "archives", "id": ref["id"], "offset": 0, "length": ref["bytes"], "sha256": ref["sha256"]}
            ]}
            [copy] = financial(api, owner, "/rpc/export_page", page)["items"]
            raw = base64.b64decode(copy["base64"])
            self.assertEqual(hashlib.sha256(raw).hexdigest(), ref["sha256"])
            self.assertEqual(json.loads(raw), before)
            for token in (owner, other):
                _request(auth, "/logout", data={}, token=token)
        with target.connect() as conn:
            self.assertEqual(conn.execute("""
                select (select count(*) from auth.sessions), (select count(*) from billing.documents),
                       (select count(*) from public.email_logs), (select count(*) from billing.dispatches),
                       (select count(*) from public.mission_response_outbox where status='pending' and attempts=0)
            """).fetchone(), (0, 1, 0, 0, 1))
