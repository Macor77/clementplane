"""Install the private schema with the pinned Supabase CLI on disposable PostgreSQL."""
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest

import psycopg

from clean_start import defaults, fresh
from preview_install import FILENAME, FIXTURES, ROOT, prepare, private


def check_installation(conn):
    # The fixture has its own independent loopback, account and service guards.
    result = conn.execute(private((FIXTURES / "mission_invoice.sql").read_text(encoding="utf-8")), prepare=False)
    if not result.nextset() or not result.fetchone()[0].startswith("PASS ·"):
        raise RuntimeError("Mission and invoice rehearsal failed")


def run_cli(directory, pg, conn):
    if conn.info.host != "127.0.0.1" or conn.info.port != pg.port or conn.info.user != "postgres":
        raise RuntimeError("Loopback fixture only")
    binary = ROOT / "node_modules/@supabase/cli-linux-x64/bin/supabase"
    # No linked project, inherited environment, credentials on argv or CLI
    # diagnostics in CI. The test container only has loopback networking.
    env = {"HOME": str(directory), "PATH": os.environ["PATH"], "CI": "true",
           "HTTP_PROXY": "http://127.0.0.1:1", "HTTPS_PROXY": "http://127.0.0.1:1",
           "SUPABASE_TELEMETRY_DISABLED": "1", "PGPASSWORD": conn.pgconn.password.decode()}
    result = subprocess.run([binary, "db", "query", "--file", directory / FILENAME, "--db-url",
                             f"postgresql://postgres@127.0.0.1:{pg.port}/postgres?sslmode=disable",
                             "--workdir", directory, "--yes"],
                            cwd=directory, env=env, stdin=subprocess.DEVNULL,
                            capture_output=True, timeout=45)
    if result.returncode:
        raise RuntimeError("Local migration failed with CLI exit status " + str(result.returncode))


@unittest.skipUnless(os.environ.get("BILLING_TEST_GOTRUE"), "Configurer GoTrue de recette")
class PreviewTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = TemporaryDirectory(prefix="cp-install-")
        cls.addClassCleanup(temp.cleanup)
        cls.folder = Path(temp.name) / "preview"
        prepare(cls.folder)
        cls.body = (cls.folder / FILENAME).read_text(encoding="utf-8")

    def test_package_is_separate_and_never_overwrites(self):
        with self.assertRaises(FileExistsError):
            prepare(self.folder)
        with self.assertRaises(ValueError):
            prepare(ROOT / "supabase" / "new")
        self.assertEqual([p.name for p in self.folder.glob("*.sql")], [FILENAME])
        self.assertFalse((self.folder / "supabase/migrations").exists())
        self.assertEqual(self.folder.stat().st_mode & 0o077, 0)
        self.assertNotIn("@example.invalid", self.body)

    def test_cli_blank_without_touching_version_history(self):
        with fresh() as (target, conn):
            before = defaults(conn)
            run_cli(self.folder, target, conn)
            self.assertIsNone(conn.execute("select to_regclass('supabase_migrations.schema_migrations')").fetchone()[0])
            self.assertEqual(defaults(conn), before)
            check_installation(conn)

    def test_substituted_trigger_aborts_install_even_with_unchanged_count(self):
        swapped = self.body.replace("CREATE TRIGGER calendar_dates_changed ",
                                    "CREATE TRIGGER unexpected_calendar_trigger ", 1)
        self.assertNotEqual(swapped, self.body)
        with fresh() as (_, conn):
            with self.assertRaisesRegex(psycopg.Error, "Invalid rehearsal installation"):
                conn.execute(swapped, prepare=False)
            self.assertEqual(conn.execute("""
                select to_regnamespace('cp_rehearsal'), to_regrole('billing_writer'),
                       (select count(*) from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal)
            """).fetchone(), (None, None, 0))

    def test_initial_version_only_and_rollback_on_final_failure(self):
        with fresh() as (_, conn):
            conn.execute("""
                create schema supabase_migrations;
                create table supabase_migrations.schema_migrations(version text primary key);
                insert into supabase_migrations.schema_migrations values ('20260716180000');
            """)
            fault = self.body.replace("end $cp_install$;", "raise exception 'Final fault'; end $cp_install$;")
            with self.assertRaisesRegex(psycopg.Error, "Final fault"):
                conn.execute(fault, prepare=False)
            self.assertEqual(conn.execute("""
                select to_regnamespace('cp_rehearsal'),to_regnamespace('billing'),to_regnamespace('dossier'),
                    to_regrole('billing_writer'),to_regrole('dossier_runtime'),
                    (select count(*) from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal)
            """).fetchone(), (None, None, None, None, None, 0))
            conn.execute(self.body, prepare=False)
            with self.assertRaisesRegex(psycopg.Error, "Empty rehearsal required"):
                conn.execute(self.body, prepare=False)
            check_installation(conn)
            self.assertEqual(conn.execute("select version from supabase_migrations.schema_migrations").fetchall(),
                             [("20260716180000",)])

    def test_reject_occupied_or_unknown_target(self):
        with fresh() as (_, conn):
            for setup, message in (
                ("create table public.preexisting(id int)", "Empty rehearsal required"),
                ("insert into auth.users(id) values (gen_random_uuid())", "Empty rehearsal required"),
                ("create role billing_writer nologin", "Empty rehearsal required"),
                ("create schema email_delivery_private", "Empty rehearsal required"),
                ("create schema storage; create table storage.objects(id int); "
                 "create table storage.buckets(id int); insert into storage.buckets values (1)", "Storage not empty"),
                ("create schema supabase_migrations; create table supabase_migrations.schema_migrations(version text); "
                 "insert into supabase_migrations.schema_migrations values ('20260802000000')", "Unexpected migration history"),
            ):
                with self.subTest(message=message), conn.transaction(force_rollback=True):
                    conn.execute(setup)
                    with self.assertRaisesRegex(psycopg.Error, message), conn.transaction():
                        conn.execute(self.body, prepare=False)
                    self.assertIsNone(conn.execute("select to_regnamespace('cp_rehearsal')").fetchone()[0])
