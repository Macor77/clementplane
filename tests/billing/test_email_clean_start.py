"""Reviewed mail defaults and namespace boundaries on a disposable PostgreSQL.

This complements the full GoTrue/PG17 blank-install and restore tests. No mail
worker, provider, remote database, bank-account or invoice transport is started.
"""
import unittest

from cluster import Cluster, ROOT
from clean_start import EMAIL_DELIVERY_CONTROLS, EMAIL_DELIVERY_SEED, review_email_delivery
from recovery_inventory import inventory
from preview_install import billing, reviewed_hooks
from preview_restore import _defer_hooks, _inserts, EFFECTS


class EmailDeliverySeedTest(unittest.TestCase):
    def setUp(self):
        self.pg = Cluster()
        self.addCleanup(self.pg.close)
        self.pg.start()
        with self.pg.connect() as conn:
            # Platform dependencies only. The migration and its grants remain
            # byte-for-byte identical to the candidate application migration.
            conn.execute("""
                create role anon; create role authenticated; create role service_role;
                create schema auth;
                create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
                create function public.is_platform_admin() returns boolean language sql stable as $$select false$$;
                create table public.email_logs(id uuid primary key default gen_random_uuid(),recipient_email text not null,
                  email_type text not null,status text default 'pending',metadata jsonb default '{}',provider_message_id text,
                  sent_at timestamptz,failed_at timestamptz,error_message text,delivered_at timestamptz,opened_at timestamptz,
                  clicked_at timestamptz,last_provider_event text,last_provider_event_at timestamptz,created_at timestamptz default now());
                revoke all on public.email_logs from anon,authenticated;
                grant usage on schema public,auth to anon,authenticated,service_role;
            """)
            conn.execute((ROOT / 'supabase/migrations/20261230160000_email_deliverability.sql').read_text())

    def test_seed_matches_reviewed_migration_and_restores_without_source_timestamps(self):
        with self.pg.connect() as conn:
            review_email_delivery(conn)
            before = conn.execute('select min(updated_at) from email_delivery_private.controls').fetchone()[0]
            conn.execute('delete from email_delivery_private.controls')
            review_email_delivery(conn, empty=True)
            conn.execute(EMAIL_DELIVERY_SEED)
            review_email_delivery(conn)
            self.assertGreater(conn.execute('select min(updated_at) from email_delivery_private.controls').fetchone()[0], before)
            self.assertEqual(tuple(conn.execute('select stream,paused,hourly_limit,daily_limit from email_delivery_private.controls order by stream').fetchall()), EMAIL_DELIVERY_CONTROLS)

    def test_unreviewed_states_and_reopened_permissions_are_rejected(self):
        mutations = [
            "update email_delivery_private.controls set paused=false where stream='news'",
            "insert into email_delivery_private.suppressions values('test@example.invalid','*','invalid',now())",
            "grant usage on schema email_delivery_private to authenticated",
            "grant select on email_delivery_private.events to anon",
            "grant select(recipient_email) on email_delivery_private.attempts to authenticated",
            "grant execute on function public.reserve_email_delivery(uuid,text,text,text) to authenticated",
            "revoke execute on function public.finish_email_delivery(uuid,text,text) from service_role",
            "alter table email_delivery_private.events disable row level security",
        ]
        with self.pg.connect() as conn:
            for change in mutations:
                with self.subTest(change=change), conn.transaction(force_rollback=True):
                    conn.execute(change)
                    with self.assertRaises(RuntimeError):
                        review_email_delivery(conn)
            review_email_delivery(conn)

    def test_recovery_inventory_includes_all_five_mail_tables(self):
        before = inventory(self.pg)
        tables = {name for (schema, name) in before if schema == 'email_delivery_private'}
        self.assertEqual(tables, {'controls', 'attempts', 'events', 'suppressions', 'control_history'})
        self.assertEqual(before['email_delivery_private', 'controls'][0], 4)
        with self.pg.connect() as conn:
            conn.execute("update email_delivery_private.controls set hourly_limit=99 where stream='news'")
        after = inventory(self.pg)
        self.assertNotEqual(before['email_delivery_private', 'controls'], after['email_delivery_private', 'controls'])

    def test_snapshot_restores_modified_controls_and_original_timestamps_exactly(self):
        with self.pg.connect() as conn:
            conn.execute("""update email_delivery_private.controls set hourly_limit=99,
                updated_at='2026-12-01T10:00:00Z',updated_by='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
                where stream='news'""")
        expected = inventory(self.pg)
        records = _inserts(self.pg, ['--schema=email_delivery_private'], 4)
        with self.pg.connect() as conn:
            conn.execute('delete from email_delivery_private.controls')
            conn.execute(EMAIL_DELIVERY_SEED)
        self.assertNotEqual(expected, inventory(self.pg))
        with self.pg.connect() as conn:
            conn.execute('delete from email_delivery_private.controls')
            conn.execute(records)
        self.assertEqual(expected, inventory(self.pg))

    def test_manifest_keeps_the_exact_private_immutable_triggers(self):
        with self.pg.connect() as conn:
            actual = sorted(row[0]+';' for row in conn.execute("""
                select pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid=t.tgrelid
                where not t.tgisinternal and c.relnamespace='email_delivery_private'::regnamespace
            """))
        expected = sorted(line for line in reviewed_hooks(False) if ' ON email_delivery_private.' in line)
        self.assertEqual(actual, expected)
        self.assertEqual(len(actual), 2)


class EmailPreviewContractTest(unittest.TestCase):
    def test_billing_inventory_and_recovery_remove_only_known_default_rows(self):
        self.assertIn('-- 032_reminder_review.sql', billing())
        body = '\n'.join([
            *reviewed_hooks(True),
            *(f'create trigger {name} before insert on fixture_table for each row execute function fixture_hook();' for name in EFFECTS),
            *(f'insert into cp_rehearsal."competency_catalog" (name) values (\'Fixture-{i}\');' for i in range(12)),
            EMAIL_DELIVERY_SEED,
        ])
        restored, _ = _defer_hooks(body)
        self.assertNotIn(EMAIL_DELIVERY_SEED, restored)
        for changed in [body.replace(EMAIL_DELIVERY_SEED,''), body+'\n'+EMAIL_DELIVERY_SEED,
                        body.replace("('news',true,100,1000)", "('news',false,100,1000)")]:
            with self.assertRaisesRegex(RuntimeError,'email delivery reference rows'):
                _defer_hooks(changed)

    def test_only_initial_contents_are_replaced_during_snapshot_restore(self):
        guard = (ROOT / 'tests/billing/replay/preview_guard.sql').read_text()
        head, rest = guard.split('     -- BEGIN EXPECTED EMPTY RECORDS')
        contents, tail = rest.split('     -- END EXPECTED EMPTY RECORDS')
        self.assertTrue(head.endswith("     or pg_has_role(current_user,'billing_writer','set')\n"))
        self.assertIn('jsonb_agg(jsonb_build_array(stream,paused,hourly_limit,daily_limit)', contents)
        self.assertIn('controls where updated_by is not null', contents)
        self.assertNotIn('email_delivery_private.controls', head + tail)
        self.assertIn("has_schema_privilege(r.oid,'email_delivery_private','USAGE')", head)
        self.assertIn('has_any_column_privilege(r.oid,c.oid', head)
        self.assertIn('not relrowsecurity', head)
        self.assertIn('cp_rehearsal.reserve_email_delivery', head)
