"""Rehearse empty and interrupted provisioning without changing migration history."""
import os
import unittest

import psycopg

import clean_start as boot
import test_replay as replay


@unittest.skipUnless(os.environ.get("BILLING_TEST_GOTRUE"), "Configurer GoTrue de recette")
class CleanStartTest(unittest.TestCase):
    def test_interrupted_history_and_separate_billing(self):
        with boot.fresh() as (target, conn):
            conn.execute("""
                create schema supabase_migrations;
                create table supabase_migrations.schema_migrations(version text primary key);
                insert into supabase_migrations.schema_migrations values ('20260716180000');
            """)
            # This is the same failure mode as on the empty hosted branch.
            second = boot.ROOT / "supabase/migrations/20260716183000_adjust_missions_schema.sql"
            with self.assertRaisesRegex(RuntimeError, r"\[42P01\]"):
                replay.execute(conn, second)
            boot.install_on_blank(target, conn)
            boot.review_email_delivery(conn)
            self.assertEqual(conn.execute("select version from supabase_migrations.schema_migrations").fetchall(),
                             [("20260716180000",)])
            self.assertEqual(conn.execute("""
                select (select count(*) from pg_tables where schemaname='public' and rowsecurity),
                       (select count(*) from pg_tables where schemaname='billing' and rowsecurity),
                       (select count(*) from public.organizations),
                       (select count(*) from public.trainers),
                       (select count(*) from auth.users)
            """).fetchone(), (44, 34, 0, 0, 0))
            with self.assertRaisesRegex(RuntimeError, "Blank local"):
                boot.install_on_blank(target, conn)
            replay.execute(conn, replay.FIXTURES / "mission_invoice.sql")

    def test_new_platform_without_implicit_grants(self):
        with boot.fresh() as (target, conn):
            conn.execute("""
                alter default privileges in schema public revoke execute on functions from authenticated;
                alter default privileges in schema public revoke select,insert,update,delete on tables from authenticated;
            """)
            self.assertEqual(boot.defaults(conn), "closed")
            boot.install_on_blank(target, conn)
            self.assertEqual(boot.defaults(conn), "closed")
            with conn.transaction(force_rollback=True):
                conn.execute("create table public.future_private(id int)")
                self.assertFalse(conn.execute("""
                    select has_table_privilege('authenticated','public.future_private','SELECT')
                """).fetchone()[0])
            replay.execute(conn, replay.FIXTURES / "mission_invoice.sql")

    def test_unknown_state_and_fault_before_commit(self):
        with boot.fresh() as (_, conn):
            # Each independent blocker leaves no schema or role behind.
            for stmt, reason in [
                ("set local clementplane.replay='off'", "Blank local"),
                ("create table public.existing(id int)", "Blank local"),
                ("create schema billing", "Blank local"),
                ("create schema email_delivery_private", "Blank local"),
                ("alter default privileges in schema public grant select on tables to anon", "Blank local"),
                ("insert into auth.users(id) values(gen_random_uuid())", "Blank local"),
                ("""create schema supabase_migrations;
                    create table supabase_migrations.schema_migrations(version text);
                    insert into supabase_migrations.schema_migrations values('20260716183000')""", "history"),
            ]:
                with self.subTest(reason=reason), conn.transaction(force_rollback=True):
                    conn.execute(stmt)
                    with self.assertRaisesRegex(RuntimeError, reason):
                        boot.guard(conn)
            baseline = boot.build()
            ddl, hooks, labels = baseline
            defaults = conn.execute("select defaclacl from pg_default_acl order by defaclobjtype").fetchall()
            # Fail after tables, ACLs and the first trigger have been installed.
            with self.assertRaises(psycopg.errors.DuplicateObject):
                boot._apply(conn, (ddl, [hooks[0], hooks[0]], labels))
            boot.guard(conn)
            self.assertEqual(defaults, conn.execute(
                "select defaclacl from pg_default_acl order by defaclobjtype").fetchall())
            # Also fail closed if a protected function or table would be reopened.
            for grant in ["grant insert on public.feature_announcements to authenticated",
                          "grant execute on function public.calendar_claim() to authenticated",
                          "grant usage on schema email_delivery_private to authenticated",
                          "grant select on email_delivery_private.events to anon",
                          "grant execute on function public.reserve_email_delivery(uuid,text,text,text) to authenticated"]:
                with self.assertRaisesRegex(RuntimeError, "permissions"):
                    boot._apply(conn, (ddl + "\n" + grant + ";", hooks, labels))
                boot.guard(conn)
            # Known namespace is included, but unreviewed config is never copied.
            with self.assertRaisesRegex(RuntimeError, "initial email delivery policy"):
                boot._apply(conn, (ddl + "\ninsert into email_delivery_private.controls(stream,paused,hourly_limit,daily_limit) values('news',false,100,1000);", hooks, labels))
            boot.guard(conn)
            boot._apply(conn, baseline)
            boot.review_email_delivery(conn)
            self.assertEqual(boot.catalog(conn), labels)
            self.assertEqual(boot.triggers(conn), hooks)
            self.assertIsNone(conn.execute("select to_regnamespace('billing')").fetchone()[0])
