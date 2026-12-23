"""Compare effective permissions before and after the isolated RLS change."""
import json
import os
import unittest

import psycopg

from clean_start import fresh
from preview_install import FIXTURES, migration
from preview_permissions_fixture import ACTORS, seed


def grants(conn):
    return conn.execute("""
        select t.relname, t.relacl::text, a.attname, a.attacl::text
        from pg_class t join pg_attribute a on a.attrelid=t.oid
        where t.relnamespace='cp_rehearsal'::regnamespace and t.relkind='r'
          and a.attnum>0 and not a.attisdropped
        order by t.relname,a.attnum
    """).fetchall()


@unittest.skipUnless(os.environ.get("BILLING_TEST_GOTRUE"), "Configurer GoTrue de recette")
class PreviewPermissionsTest(unittest.TestCase):
    def actor(self, name):
        user = str(self.ids[name]) if name else ""
        claims = {"role": "authenticated"}
        if user:
            claims["sub"] = user
        self.conn.execute("""select set_config('request.jwt.claim.sub',%s,true),
                                    set_config('request.jwt.claims',%s,true)""", (user, json.dumps(claims)))
        self.assertEqual(self.conn.execute("select auth.uid()").fetchone()[0], self.ids.get(name))

    def visible(self, query, expected):
        # Reuse prepared SQL on the same connection across account changes.
        rows = self.conn.execute(query, prepare=True).fetchall()
        self.assertCountEqual([row[0] for row in rows], [self.ids[key] for key in expected.split()], query)

    def changes(self, query, count):
        with self.conn.transaction(force_rollback=True):
            self.assertEqual(self.conn.execute(query, self.ids).rowcount, count, query)

    def denied(self, query):
        with self.assertRaises(psycopg.errors.InsufficientPrivilege, msg=query), self.conn.transaction(force_rollback=True):
            self.conn.execute(query, self.ids)

    def check_application(self):
        self.conn.execute("set local role authenticated")
        # A viewer can see the linked trainer and mission, but only their
        # own membership. A suspended manager loses the organization scope.
        group = "owner manager viewer suspended"
        matrix = (
            ("owner", group, "alex_card", "hist_a", ""),
            ("viewer", "viewer", "alex_card", "hist_a", ""),
            ("manager", group, "alex_card", "hist_a", ""),
            ("suspended", "suspended", "", "", ""),
            ("other", "other", "sam_card", "hist_b hist_guest", ""),
            ("alex", "", "alex_card", "hist_a hist_guest", "support_a"),
            ("sam", "", "sam_card", "hist_b", "support_b"),
            ("admin", "", "", "", "support_a support_b support_public"),
            (None, "", "", "", ""),
            ("alex", "", "alex_card", "hist_a hist_guest", "support_a"),
        )
        self.assertEqual({row[0] for row in matrix if row[0]}, set(ACTORS))
        for actor, members, trainers, history, support in matrix:
            with self.subTest(actor=actor):
                self.actor(actor)
                self.visible("select id from cp_rehearsal.profiles", actor or "")
                self.visible("select user_id from cp_rehearsal.organization_members", members)
                self.visible("select id from cp_rehearsal.trainers", trainers)
                self.visible("select id from cp_rehearsal.mission_trainer_history", history)
                self.visible("select id from cp_rehearsal.support_requests", support)

        self.actor("alex")
        self.changes("update cp_rehearsal.profiles set first_name='A' where id=%(alex)s", 1)
        self.changes("update cp_rehearsal.profiles set first_name='A' where id=%(sam)s", 0)
        self.denied("update cp_rehearsal.profiles set id=gen_random_uuid() where id=%(alex)s")
        self.denied("insert into cp_rehearsal.profiles(id) values (gen_random_uuid())")
        self.denied("update cp_rehearsal.trainers set nom='B' where id=%(alex_card)s")
        self.changes("update cp_rehearsal.support_requests set status='closed' where id=%(support_a)s", 0)
        self.actor("admin")
        self.changes("update cp_rehearsal.support_requests set status='closed'", 3)
        self.denied("update cp_rehearsal.support_requests set message='Autre contenu'")
        self.actor("manager")
        self.changes("update cp_rehearsal.organization_members set role='manager' where user_id=%(viewer)s", 0)
        self.actor("owner")
        self.changes("update cp_rehearsal.organization_members set role='manager' where user_id=%(viewer)s", 1)
        self.denied("update cp_rehearsal.organization_members set role='owner' where user_id=%(viewer)s")

        # These ACLs are intentionally closed, regardless of the predicates.
        for table in ("organismes", "formateurs", "organisme_formateurs", "trainer_availability_history"):
            self.denied("select * from cp_rehearsal." + table)
        self.conn.execute("set local role anon")
        self.denied("select id from cp_rehearsal.profiles")
        self.denied("select id from cp_rehearsal.formateurs")

    def check_latent_policies(self):
        # Make otherwise dormant row predicates measurable ONLY on this
        # disposable database, within a savepoint unconditionally rolled back.
        self.conn.execute("""
            grant select,insert,update on cp_rehearsal.organismes,cp_rehearsal.formateurs,
                cp_rehearsal.organisme_formateurs to authenticated;
            grant select on cp_rehearsal.trainer_availability_history to authenticated;
            set local role authenticated;
        """)
        for actor, organizations, cards, links, history in (
            ("owner", "old_a", "private_a linked_b public_a", "linked_b", "avail_a"),
            ("other", "old_b", "personal_b private_b linked_b public_a", "private_b", "avail_b"),
            ("alex", "", "personal_b public_a", "", "avail_a"),
            ("sam", "", "public_a", "", "avail_b"),
            ("viewer", "", "public_a", "", "avail_a"),
            ("suspended", "", "public_a", "", ""),
            ("admin", "", "public_a", "", ""),
        ):
            with self.subTest(latent=actor):
                self.actor(actor)
                self.visible("select id from cp_rehearsal.organismes", organizations)
                self.visible("select id from cp_rehearsal.formateurs", cards)
                self.visible("select formateur_id from cp_rehearsal.organisme_formateurs", links)
                self.visible("select id from cp_rehearsal.trainer_availability_history", history)

        self.actor("owner")
        self.changes("insert into cp_rehearsal.organismes(name,owner_id) values ('Essai',%(owner)s)", 1)
        self.denied("insert into cp_rehearsal.organismes(name,owner_id) values ('Essai',%(other)s)")
        self.changes("update cp_rehearsal.organismes set name='Essai'", 1)
        self.denied("update cp_rehearsal.organismes set owner_id=%(other)s where id=%(old_a)s")
        insert = "insert into cp_rehearsal.formateurs(first_name,last_name,created_by_organisme_id)"
        self.changes(insert + " values ('A','B',%(old_a)s)", 1)
        self.denied(insert + " values ('A','B',%(old_b)s)")
        link = "insert into cp_rehearsal.organisme_formateurs(organisme_id,formateur_id)"
        self.changes(link + " values (%(old_a)s,%(private_a)s)", 1)
        self.denied(link + " values (%(old_b)s,%(private_a)s)")
        self.changes("update cp_rehearsal.organisme_formateurs set is_reference=true", 1)
        self.denied("update cp_rehearsal.organisme_formateurs set organisme_id=%(old_b)s")
        self.changes("update cp_rehearsal.formateurs set ville='A' where id=%(private_a)s", 1)
        self.changes("update cp_rehearsal.formateurs set ville='A' where id in (%(public_a)s,%(linked_b)s)", 0)
        self.denied("update cp_rehearsal.formateurs set visibility='public' where id=%(private_a)s")
        self.denied("update cp_rehearsal.formateurs set created_by_organisme_id=%(old_b)s where id=%(private_a)s")
        # UPDATE can qualify through the OF on the old row and the profile
        # on the new row. The two permissive alternatives apply independently.
        self.changes("""update cp_rehearsal.formateurs set visibility='public',profile_id=%(owner)s
                        where id=%(private_a)s""", 1)
        self.actor("alex")
        self.changes("update cp_rehearsal.formateurs set ville='B' where id=%(personal_b)s", 1)
        self.denied("update cp_rehearsal.formateurs set profile_id=null where id=%(personal_b)s")

    def test_same_permissions_before_and_after(self):
        plan = (FIXTURES / "preview_policies.sql").read_text(encoding="utf-8")
        body = migration()
        self.assertEqual(body.count(plan), 1)
        with fresh() as (_, conn):
            self.conn = conn
            conn.execute(body.replace(plan, ""), prepare=False)
            acl = grants(conn)
            with conn.transaction(force_rollback=True):
                self.ids = seed(conn)
                for phase in ("before", "after"):
                    if phase == "after":
                        conn.execute(plan, prepare=False)
                    self.assertEqual(grants(conn), acl)
                    with self.subTest(phase=phase):
                        with conn.transaction(force_rollback=True):
                            self.check_application()
                        with conn.transaction(force_rollback=True):
                            self.check_latent_policies()
                        self.assertEqual(grants(conn), acl)
            self.assertEqual(grants(conn), acl)
            self.assertEqual(conn.execute("select count(*) from auth.users").fetchone(), (0,))
