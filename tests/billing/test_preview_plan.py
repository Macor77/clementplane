"""Access checks on the managed-style schema, never an existing project."""
import os
import re
import unittest

import psycopg

from clean_start import fresh
from preview_benchmark import baseline, benchmark
from preview_install import FIXTURES, migration


def definitions(conn):
    return conn.execute("""
        select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
        from pg_policies where schemaname in ('cp_rehearsal','billing','dossier')
        order by 1,2,3
    """).fetchall()


def normalize_lookup(expr):
    return re.sub(r"\( SELECT (auth\.uid|cp_rehearsal\.is_platform_admin)\(\) AS \w+\)", r"\1()", expr)


def coverage(rows):
    # Compare conditions *including both write checks*, disregarding only
    # scalar lookups moved into an InitPlan, repeated clauses and the name
    # of each coalesced policy. Keep all correlation and AND/OR grouping.
    result = {}
    for schema, table, name, kind, roles, action, using, check in rows:
        key = (schema, table, kind, tuple(roles), action)
        conditions = result.setdefault(key, (set(), set()))
        for group, clause in zip(conditions, (using, check)):
            if not clause:
                continue
            clause = normalize_lookup(clause)
            if name in ("OF peut lire formateurs accessibles", "formateurs_select_accessible", "formateurs_update_accessible",
                        "mission_trainer_history_select", "trainer_availability_history_select",
                        "support_requests_select"):
                # Split the outer disjunction only. The OF subcondition on
                # formateurs may have been flattened by the PostgreSQL parser.
                depth = 0
                start = 1
                for pos, char in enumerate(clause):
                    depth += int(char == "(") - int(char == ")")
                    if depth == 1 and clause.startswith(" OR ", pos):
                        group.add(clause[start:pos])
                        start = pos + 4
                group.add(clause[start:-1])
            else:
                group.add(clause)
    return result


def direct(rows):
    return [row[2] for row in rows if row[0] == "cp_rehearsal" and
            any("auth.uid()" in (part or "").replace("SELECT auth.uid()", "") for part in row[-2:])]


def multiple(rows):
    counts = {}
    for schema, table, _, kind, roles, action, *_ in rows:
        if schema == "cp_rehearsal" and kind == "PERMISSIVE":
            for role in roles:
                for command in (["SELECT","INSERT","UPDATE","DELETE"] if action == "ALL" else [action]):
                    key = (schema, table, role, command)
                    counts[key] = counts.get(key, 0) + 1
    return [key for key, n in counts.items() if n > 1]


@unittest.skipUnless(os.environ.get("BILLING_TEST_GOTRUE"), "Configurer les services locaux de recette")
class PolicyPlanTest(unittest.TestCase):
    def test_equivalent_policy_predicates(self):
        initial, changes = baseline()
        with fresh() as (_, conn):
            conn.execute(initial, prepare=False)
            before = definitions(conn)
            self.assertEqual((len(direct(before)), len(multiple(before))), (21, 7))
            conn.execute(changes, prepare=False)
            after = definitions(conn)
            self.assertEqual((direct(after), multiple(after)), ([], []))
            self.assertEqual(len(before) - len(after), 7)
            self.assertEqual([r for r in before if r[0] != "cp_rehearsal"],
                             [r for r in after if r[0] != "cp_rehearsal"])
            previous, current = coverage(before), coverage(after)
            self.assertEqual(previous.keys(), current.keys())
            for key, clauses in previous.items():
                with self.subTest(table=key[1], action=key[4]):
                    self.assertEqual(clauses, current[key])
            with self.assertRaisesRegex(psycopg.Error, "Unexpected rehearsal policy set"):
                conn.execute(changes, prepare=False)
            self.assertEqual(definitions(conn), after)

    def test_volume_rehearsal_undoes_all_writes(self):
        trial = (FIXTURES / "preview_measure.sql").read_text(encoding="utf-8")
        with fresh() as (_, conn):
            for step, ddl in zip(("before", "after"), baseline()):
                with self.subTest(step=step):
                    conn.execute(ddl, prepare=False)
                    result = conn.execute(trial, prepare=False)
                    self.assertTrue(result.nextset())
                    readings = result.fetchone()[0]
                    self.assertEqual({name: row["visible"] for name, row in readings.items()},
                                     {"support_requests": 400, "mission_trainer_history": 400})
                    self.assertEqual(conn.execute("""
                        select current_user, (select count(*) from auth.users),
                               (select count(*) from cp_rehearsal.support_requests),
                               (select count(*) from cp_rehearsal.mission_trainer_history)
                    """).fetchone(), ("postgres", 0, 0, 0))

    def test_dual_profile_keeps_personal_invoices_separate_from_organization(self):
        trial = (FIXTURES / "preview_dual_profile.sql").read_text(encoding="utf-8")
        with fresh() as (_, conn):
            conn.execute(migration(), prepare=False)
            # Supply only the empty storage inventory used by the hosted guards.
            conn.execute("create schema storage; create table storage.objects(id uuid primary key)", prepare=False)
            result = conn.execute(trial, prepare=False)
            self.assertTrue(result.nextset())
            self.assertEqual(result.fetchone(), ("dual-profile-ok",))
            self.assertEqual(conn.execute("""
                select current_user, (select count(*) from auth.users),
                    (select count(*) from cp_rehearsal.organization_members),
                    (select count(*) from cp_rehearsal.trainers),
                    (select count(*) from cp_rehearsal.email_logs),
                    (select count(*) from billing.pilot_seats),
                    (select count(*) from billing.series),
                    (select count(*) from billing.documents),
                    (select count(*) from billing.dispatches)
            """).fetchone(), ("postgres", 0, 0, 0, 0, 0, 0, 0, 0))

    def test_once_per_statement_without_timing_threshold(self):
        sample = benchmark(rows=2500, repeats=2)
        for name, result in sample["after"].items():
            with self.subTest(name=name):
                self.assertEqual(sample["before"][name]["visible"], result["visible"])
                self.assertIn(1, result["init_loops"])
                self.assertTrue(all(n in (0,1) for n in result["init_loops"]))
