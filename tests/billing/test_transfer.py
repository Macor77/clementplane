"""One disposable, offline scenario for the exact QA-0001 billing fixture."""
from hashlib import sha256
import json
import os
import unittest

import psycopg
from psycopg import sql

from cluster import Cluster
import test_replay as replay


TRANSFER = (replay.FIXTURES / "transfer.sql").read_text(encoding="utf-8")
SWITCHES = (replay.FIXTURES / "switches.sql").read_text(encoding="utf-8")
MARKER = "set local clementplane.recovery='synthetic_qa_0001'"


def transfer(conn, mode="export", body=None, checksum=None, *, marked=True):
    # The outer envelope is JSON. Its body remains the exact UTF-8 string produced
    # by PostgreSQL, including the decimal scale of the archived amounts.
    with conn.transaction():
        if marked:
            conn.execute(MARKER)
        conn.execute(TRANSFER)
        return conn.execute("select pg_temp.qa_billing(%s,%s,%s)", (mode, body, checksum)).fetchone()[0]


def altered(conn, payload, expression):
    # Signatures here detect transport errors only. Recompute the digest of each
    # deliberately invalid test case so the structural checks run independently.
    query = sql.SQL("select ({})::text from (select %s::jsonb as p) q").format(sql.SQL(expression))
    body = conn.execute(query, (payload,)).fetchone()[0]
    return body, sha256(body.encode()).hexdigest()


@unittest.skipUnless(os.environ.get("BILLING_TEST_GOTRUE"), "Configurer le binaire GoTrue de recette")
class BillingTransferTest(unittest.TestCase):
    def fresh(self):
        pg = Cluster()
        self.addCleanup(pg.close)
        pg.start()
        return pg

    def assert_empty(self, conn):
        tables = conn.execute("""
            select relname from pg_class where relnamespace='billing'::regnamespace and relkind='r'
        """).fetchall()
        self.assertEqual(len(tables), 34)
        for table, in tables:
            check = sql.SQL("select exists(select from billing.{})").format(sql.Identifier(table))
            self.assertFalse(conn.execute(check).fetchone()[0], table)
        self.assertFalse(conn.execute("""
            select exists(select from pg_trigger t join pg_class r on t.tgrelid=r.oid
                          where r.relnamespace='billing'::regnamespace and t.tgenabled<>'O')
        """).fetchone()[0])

    def assert_same_export(self, conn, source):
        actual = transfer(conn)
        self.assertEqual(actual["sha256"], source["sha256"])
        self.assertTrue(actual == source, "Re-export differs from the original QA fixture")

    def check_source(self, conn):
        with self.assertRaisesRegex(psycopg.errors.RaiseException, "QA_OPERATOR_OR_MARKER"):
            transfer(conn, marked=False)
        with self.assertRaisesRegex(psycopg.errors.RaiseException, "QA_OPERATOR_OR_MARKER"):
            transfer(conn, "unknown")
        for statement, reason in [
            ("set local clementplane.replay='unexpected'", "QA_OPERATOR_OR_MARKER"),
            ("alter table billing.series add column unwanted text", "QA_COLUMN_DRIFT"),
            ("alter table billing.memberships disable trigger audit_membership", "QA_TRIGGERS"),
            ("insert into auth.users(id,raw_user_meta_data) values (gen_random_uuid(),'{}')", "QA_ACTORS"),
            ("update auth.users set email='placeholder@example.invalid' where id=(select id from auth.users limit 1)",
             "QA_ACTORS"),
        ]:
            with self.subTest(source=statement), conn.transaction(force_rollback=True):
                conn.execute(statement)
                with self.assertRaisesRegex(psycopg.errors.RaiseException, reason):
                    transfer(conn)

    def check_refusals(self, conn, body, checksum):
        with self.assertRaisesRegex(psycopg.errors.RaiseException, "QA_DIGEST"):
            transfer(conn, "restore", body + " ", checksum)
        self.assert_empty(conn)
        for label, reason, expression in [
            ("wrong actor", "QA_ENVELOPE_OR_IDENTITIES",
             "jsonb_set(p,'{actors,0}',to_jsonb(gen_random_uuid()))"),
            ("extra table", "QA_ENVELOPE_OR_IDENTITIES", "jsonb_set(p,'{rows,forbidden}','[]')"),
            ("missing column", "QA_RECORD_COLUMNS", "p#-'{rows,documents,0,revision}'"),
            ("extra column", "QA_RECORD_COLUMNS", "jsonb_set(p,'{rows,documents,0,forbidden}','0')"),
            ("missing row", "QA_TABLE_COUNT", "p#-'{rows,mission_postings,1}'"),
            ("generated digest", "QA_RESTORE_MISMATCH",
             "jsonb_set(p,'{rows,archives,0,sha256}',to_jsonb('changed'::text))"),
            ("altered invoice", "QA_FIXTURE_CONTENT",
             "jsonb_set(p,'{rows,documents,0,snapshot,amounts,gross}','481')"),
            ("wrong series", "QA_FIXTURE_CONTENT", """
                jsonb_set(p,'{rows,series}',(select jsonb_agg(r||jsonb_build_object('last_value',
                    case when r->>'last_value'='1' then 50 else 0 end))
                    from jsonb_array_elements(p#>'{rows,series}') as r))
            """),
        ]:
            with self.subTest(payload=label):
                bad, tag = altered(conn, body, expression)
                self.assertTrue(bad != body)
                with self.assertRaisesRegex(psycopg.errors.RaiseException, reason):
                    transfer(conn, "restore", bad, tag)
                self.assert_empty(conn)

        # A native PostgreSQL error partway through must roll back both the
        # inserted rows and the transaction-local trigger changes.
        bad, tag = altered(conn, body, "jsonb_set(p,'{rows,memberships,0,user_id}',to_jsonb(gen_random_uuid()))")
        with self.assertRaises(psycopg.errors.ForeignKeyViolation):
            transfer(conn, "restore", bad, tag)
        self.assert_empty(conn)

    def test_separate_billing_recovery_and_pilot_switches(self):
        source = self.fresh()
        with replay.bootstrap(source) as conn:
            conn.execute("set clementplane.replay='local'")
            replay.execute(conn, replay.FIXTURES / "initial.sql")
            replay.install(conn)
            conn.execute("set clementplane.keep_fixture='local_restore_source'")
            replay.execute(conn, replay.FIXTURES / "mission_invoice.sql")
            conn.execute("reset clementplane.keep_fixture")
            self.check_source(conn)
            archive = transfer(conn)
            self.assertEqual((archive["records"], archive["tables"]), (22, 13))
            checksum = archive["sha256"]
            body = json.loads(json.dumps(archive))["body"]
            self.assertEqual(sha256(body.encode()).hexdigest(), checksum)

        target = self.fresh()
        self.assertNotEqual(source.port, target.port)
        with replay.restore(source, target, exclude_billing_data=True) as conn:
            conn.execute("set clementplane.replay='local'")
            self.assert_empty(conn)
            conn.execute("set timezone='Pacific/Honolulu'; set datestyle='ISO, MDY'; set bytea_output='escape'")
            self.check_refusals(conn, body, checksum)
            restored = transfer(conn, "restore", body, checksum)
            self.assertEqual(restored["sha256"], checksum)
            self.assertIsNone(restored["body"])
            self.assert_same_export(conn, archive)
            with self.assertRaisesRegex(psycopg.errors.RaiseException, "QA_NONEMPTY_TARGET"):
                transfer(conn, "restore", body, checksum)
            self.assert_same_export(conn, archive)

            conn.execute("reset bytea_output; reset timezone; reset datestyle")
            replay.execute(conn, replay.FIXTURES / "verify_restored.sql")
            self.assert_same_export(conn, archive)
            with conn.transaction():
                conn.execute(MARKER)
                conn.execute(SWITCHES)
            self.assert_same_export(conn, archive)
