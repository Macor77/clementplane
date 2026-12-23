"""Fictitious sessions only. All network traffic is replaced or restricted to loopback."""
import base64
from http.client import HTTPConnection
from io import BytesIO
import json
import os
import secrets
import unittest
from unittest.mock import patch
from uuid import uuid4

from psycopg import sql

from cluster import Cluster, set_pilot
import preproduction as probe
import test_foundation
import test_auth


REF = "a" * 20


def token(name, account, **changes):
    body = {"iss": f"https://{REF}.supabase.co/auth/v1", "sub": account,
            "email": f"billing-{name}@example.invalid", "role": "authenticated", "exp": 4102444800}
    payload = base64.urlsafe_b64encode(json.dumps({**body, **changes}).encode()).decode().rstrip("=")
    return "test." + payload + ".simulated"


class PreproductionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pg = Cluster()
        cls.addClassCleanup(cls.pg.close)
        cls.pg.start()
        cls.pg.install()

    def setUp(self):
        fixture = test_foundation.BillingTest()
        fixture.pg = self.pg
        fixture.setUp()
        self.inputs = {"project": REF, "publishable": "sb_publishable_" + "x" * 20}
        with self.pg.connect() as conn:
            set_pilot(conn, fixture.owner, fixture.other)
        for name, uid, entity, customer in (
                ("a", fixture.owner, fixture.entity, fixture.client),
                ("b", fixture.other, fixture.other_entity, fixture.other_client),
                ("outside", fixture.editor, None, None)):
            person = self.inputs[name] = {"account": str(uid), "token": token(name, str(uid))}
            if entity:
                doc = uuid4()
                with fixture.as_user(uid) as conn:
                    fixture.save(conn, doc, entity=entity, client=customer)
                    trainer = conn.execute("select public.current_trainer_profile_id()").fetchone()[0]
                person.update(entity=str(entity), trainer=str(trainer), document=str(doc))

    def test_isolation_and_withdrawal(self):
        def query(name, view, columns, count):
            with self.pg.connect(role="authenticated", user=self.inputs[name]["account"]) as conn:
                fields = sql.SQL(",").join(map(sql.Identifier, columns.split(",")))
                rows = conn.execute(sql.SQL("select {} from billing_api.{}").format(
                    fields, sql.Identifier(view))).fetchall()
                return [dict(zip(columns.split(","), map(str, row))) for row in rows]
        probe.check_views(query, self.inputs)
        with self.pg.connect() as conn:
            set_pilot(conn, self.inputs["a"]["account"])
        with self.assertRaisesRegex(probe.Stop, "profil b"):
            probe.check_views(query, self.inputs)
        probe.check_views(query, {**self.inputs, "phase": "first"})
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_control set enabled=false")
        probe.check_views(query, {**self.inputs, "phase": "closed"})
        with self.assertRaisesRegex(probe.Stop, "profil a"):
            probe.check_views(query, {**self.inputs, "phase": "first"})

    def test_no_project_no_network_and_confused_inputs(self):
        with patch.object(probe, "HTTPSConnection") as https:
            with self.assertRaises(probe.Stop):
                probe.run(self.inputs)
            with patch.object(probe, "REHEARSAL_REF", REF):
                for phase in ("outside", "invalid", "first ", "", {}, True, None, ["a"]):
                    with self.subTest(phase=phase), self.assertRaises(probe.Stop):
                        probe.run({**self.inputs, "phase": phase})
                for name in probe.PROFILES:
                    incomplete = {k: v for k, v in self.inputs.items() if k != name}
                    with self.subTest(missing=name), self.assertRaises(probe.Stop):
                        probe.run({**incomplete, "phase": "closed"})
                for update in ({"project": "b" * 20}, {"url": "https://example.invalid"},
                               {"publishable": "sb_secret_rejected"}, {"a": self.inputs["b"]}):
                    with self.assertRaises(probe.Stop):
                        probe.run({**self.inputs, **update})
                for claims in ({"iss": "https://example.invalid/auth/v1"}, {"exp": 0},
                               {"role": "service_role"}, {"email": "other@example.invalid"}):
                    p = self.inputs["outside"]
                    p["token"] = token("outside", p["account"], **claims)
                    with self.assertRaises(probe.Stop):
                        probe.run(self.inputs)
            https.assert_not_called()

    def test_remote_shape_and_fail_closed(self):
        p = self.inputs
        visible = ("a", "b")
        fault = None
        calls = []

        def response(method, path, headers):
            self.assertEqual(method, "GET")
            name = next(n for n in probe.PROFILES if headers["Authorization"] == "Bearer " + p[n]["token"])
            calls.append(name)
            item = p[name]
            account = item["account"]
            if path == "/auth/v1/user":
                data = {"id": account if fault != "session" else "", "role": "authenticated",
                        "email": f"billing-{name}@example.invalid"}
                meta = {}
            else:
                self.assertEqual(headers["Accept-Profile"], "billing_api")
                self.assertEqual(headers["Prefer"], "count=exact")
                self.assertTrue(path.startswith("/rest/v1/") and path.endswith("&limit=2"))
                entity = item.get("entity")
                view = path.split("?")[0].split("/")[-1]
                row = {"pilot_access": dict(account_id=account, trainer_id=item.get("trainer"),
                                            entity_id=entity, permission="owner"),
                       "my_entities": dict(id=entity, permission="owner"),
                       "settings": dict(id=entity),
                       "invoice_list": dict(entity_id=entity, id=item.get("document"))}[view]
                if name == "b" and fault == "other" and view == "invoice_list":
                    row["id"] = p["a"]["document"]
                data = [row] if name in visible or name == fault else []
                meta = {"Cache-Control": "public" if fault == "cache" else "private, no-store",
                        "Content-Range": "0-0/2" if fault == "truncated" else ("0-0/1" if data else "*/0"),
                        "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff"}
            res = BytesIO(json.dumps(data).encode())
            res.status = 302 if fault == "redirect" else 200
            res.getheader = {"Content-Type": "application/json", **meta}.get
            client.getresponse.return_value = res

        with patch.object(probe, "REHEARSAL_REF", REF), patch.object(probe, "HTTPSConnection") as https:
            client = https.return_value
            client.request.side_effect = response
            probe.run(p)
            https.assert_called_once_with(REF + ".supabase.co", timeout=8)
            self.assertEqual(calls, ["a", "b", "outside"] + ["a"]*4 + ["b"]*4 + ["outside"]*4 + ["a"]*4)
            for fault in ("session", "redirect", "other", "outside", "cache", "truncated"):
                with self.subTest(fault=fault), self.assertRaises(probe.Stop):
                    probe.run(p)
            for phase, visible in (("first", ("a",)), ("both", ("a", "b")), ("closed", ())):
                calls.clear()
                fault = None
                probe.run({**p, "phase": phase})
                self.assertEqual(calls, ["a", "b", "outside"] + ["a"]*4 + ["b"]*4 + ["outside"]*4 + ["a"]*4)
                for fault in set(probe.PROFILES) - set(visible):
                    with self.subTest(phase=phase, unexpected=fault), self.assertRaises(probe.Stop):
                        probe.run({**p, "phase": phase})


@unittest.skipUnless(os.environ.get("BILLING_TEST_POSTGREST") and os.environ.get("BILLING_TEST_GOTRUE"),
                     "GoTrue et PostgREST jetables requis")
class ConnectedTest(unittest.TestCase):
    # Reuse the two disposable HTTP services without rerunning the MFA test.
    setUpClass = test_auth.AuthTest.__dict__["setUpClass"]
    post = test_auth.AuthTest.__dict__["post"]
    start_gateway = test_auth.AuthTest.__dict__["start_gateway"]
    call = test_auth.AuthTest.__dict__["call"]

    def test_three_password_sessions_and_live_withdrawal(self):
        inputs = {"publishable": "sb_publishable_" + "x" * 20}
        for name in probe.PROFILES:
            credentials = {"email": f"billing-{name}@example.invalid", "password": secrets.token_urlsafe(24)}
            self.post("/signup", credentials)
            session = self.post("/token?grant_type=password", credentials)
            inputs[name] = {"account": session["user"]["id"], "token": session["access_token"]}

        with self.pg.connect() as conn:
            for index, name in enumerate(probe.PROFILES, 2):
                profile = inputs[name]
                trainer = str(uuid4())
                conn.execute("insert into trainers values(%s,%s)", (trainer, profile["account"]))
                if name != "outside":
                    entity = str(uuid4())
                    profile.update(entity=entity, trainer=trainer, document=str(uuid4()))
                    conn.execute("insert into billing.entities values(%s,'trainer',%s,'Atelier test','Rue test','30 jours')",
                                 (entity, str(index).zfill(9)))
                else:
                    # An ordinary membership by itself should not expose A's data.
                    entity = inputs["a"]["entity"]
                conn.execute("insert into billing.memberships values(%s,'trainer',%s,'owner')",
                             (entity, profile["account"]))
            set_pilot(conn, inputs["a"]["account"])
        def draft(name):
            profile = inputs[name]
            content = {"service_date": "2026-12-10", "due_date": "2099-12-31",
                       "lines": [{"label": "Formation", "unit": "heure", "quantity": "1",
                                  "unit_price": "100", "regime": "standard", "vat_rate": "20"}]}
            return dict(p_entity=profile["entity"], p_document=profile["document"], p_command=str(uuid4()),
                        p_revision=0, p_customer=None, p_kind="invoice", p_original=None, p_content=content)

        def save(name, payload):
            return self.call("rpc/save_draft", payload=payload, token=inputs[name]["token"])

        def save_once(name):
            payload = draft(name)
            status, result = save(name, payload)
            self.assertEqual(status, 200)
            self.assertEqual(result["revision"], 1)
            self.assertEqual(save(name, payload), (status, result))

        auth = HTTPConnection(self.auth.removeprefix("http://"), timeout=5)
        api = HTTPConnection(self.base.removeprefix("http://"), timeout=5)
        self.addCleanup(auth.close)
        self.addCleanup(api.close)

        def verify(phase="both"):
            probe.check_sessions({**inputs, "phase": phase},
                                 lambda headers: probe.read(auth, "/user", headers),
                                 lambda path, headers, count: probe.read(api, path, headers, expected_count=count))

        # All three sessions remain open. Only the local operator changes seats.
        save_once("a")
        verify("first")
        self.assertEqual(save("b", draft("b"))[0], 403)
        with self.pg.connect() as conn:
            conn.execute("insert into billing.pilot_seats(slot,user_id,enabled) values(2,%s,true)",
                         (inputs["b"]["account"],))
        save_once("b")
        verify()
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_seats set enabled=false where slot=2")
        with self.assertRaisesRegex(probe.Stop, "Nombre de lignes inattendu"):
            verify()
        # The intentional header rejection leaves the HTTP body unread.
        # Reconnect the transport, keeping all three authentication sessions.
        api.close()
        verify("first")
        self.assertEqual(self.call("invoice_list", token=inputs["b"]["token"]), (200, []))
        for name, expected in (("b", 403), ("a", 200)):
            self.assertEqual(save(name, {**draft(name), "p_revision": 1})[0], expected)
            self.assertEqual(save(name, {**draft(name), "p_document": str(uuid4())})[0], expected)
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_control set enabled=false")
        verify("closed")
        for name in ("a", "b"):
            self.assertEqual(save(name, {**draft(name), "p_document": str(uuid4())})[0], 403)
