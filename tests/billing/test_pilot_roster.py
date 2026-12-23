"""Private pilot preflight and stop/restart rehearsal. Only disposable accounts."""
from dataclasses import replace
from datetime import date, timedelta
import json
import unittest
from uuid import uuid4

from psycopg.types.json import Jsonb
from cluster import Cluster
from pilot_roster import Seat, check_roster


class RosterTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pg = Cluster()
        cls.addClassCleanup(cls.pg.close)
        cls.pg.start()
        cls.pg.install()

    def setUp(self):
        self.shared, self.second, self.of, self.client = (uuid4() for _ in range(4))
        roles = ("owner", "reader", "editor", "owner", "reader")
        self.all_seats = [
            Seat(slot, uuid4(), uuid4(), ((self.shared, role),))
            for slot, role in enumerate(roles, 1)
        ]
        # The same trainer can bill for two companies and work for an OF.
        self.all_seats[0] = replace(self.all_seats[0], grants=((self.shared, "owner"), (self.second, "editor")))
        self.four = self.all_seats[:4]
        with self.pg.connect() as conn:
            conn.execute("delete from billing.pilot_seats")
            conn.execute("delete from billing.pilot_control")
            conn.execute("insert into billing.pilot_control default values")
            for entity, kind in [(self.shared, "trainer"), (self.second, "trainer"), (self.of, "organization")]:
                siren = conn.execute("select lpad((count(*)+1)::text,9,'0') from billing.entities").fetchone()[0]
                conn.execute("insert into billing.entities values (%s,%s,%s,'Atelier test','Rue test','30 jours')",
                             (entity, kind, siren))
            for seat in self.all_seats:
                conn.execute("insert into auth.users values (%s)", (seat.account,))
                conn.execute("insert into public.trainers values (%s,%s)", (seat.trainer, seat.account))
                for entity, role in seat.grants:
                    conn.execute("insert into billing.memberships values (%s,'trainer',%s,%s)",
                                 (entity, seat.account, role))
                if seat.slot < 5:
                    conn.execute("insert into billing.pilot_seats(slot,user_id) values (%s,%s)",
                                 (seat.slot, seat.account))
            conn.execute("insert into billing.memberships values (%s,'organization',%s,'owner')",
                         (self.of, self.four[0].account))

    def test_exact_four_then_five_without_enabling_anyone(self):
        self.assertEqual(check_roster(self.pg, self.four[::-1]), {"ready": True, "issues": []})
        self.assertEqual(check_roster(self.pg, self.all_seats)["issues"], ["seat_missing:5"])
        with self.pg.connect() as conn:
            conn.execute("insert into billing.pilot_seats(slot,user_id) values (5,%s)", (self.all_seats[4].account,))
        self.assertTrue(check_roster(self.pg, self.all_seats)["ready"])
        self.assertEqual(check_roster(self.pg, self.four)["issues"], ["unexpected_seat:5"])
        with self.pg.connect() as conn:
            self.assertEqual(conn.execute("select enabled from billing.pilot_control").fetchall(), [(False,)])
            self.assertEqual(conn.execute("select count(*) from billing.pilot_seats where enabled").fetchone(), (0,))

    def test_one_to_three_seats_no_placeholder_accounts(self):
        for count in (3, 2, 1):
            approved = self.four[:count]
            self.assertEqual(check_roster(self.pg, approved)["issues"], [f"unexpected_seat:{count + 1}"])
            with self.pg.connect() as conn:
                conn.execute("delete from billing.pilot_seats where slot>%s", (count,))
            self.assertEqual(check_roster(self.pg, approved), {"ready": True, "issues": []})

    def test_invalid_or_duplicate_approvals_do_not_define_a_roster(self):
        self.assertFalse(check_roster(None, self.four)["ready"])
        for seats in [[], None, self.all_seats + self.four[:1]]:
            self.assertEqual(check_roster(self.pg, seats)["issues"], ["cohort_size"])
        first, other = self.four[:2]
        for patch in [dict(slot=other.slot), dict(slot=True), dict(slot=6), dict(account=other.account),
                      dict(trainer=other.trainer), dict(grants=()), dict(grants=((self.shared, "admin"),)),
                      dict(grants=first.grants + ((self.shared, "reader"),))]:
            self.assertFalse(check_roster(self.pg, [replace(first, **patch)] + self.four[1:])["ready"])

    def test_closed_state_and_exact_profile_are_required(self):
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_control set enabled=true")
            conn.execute("update billing.pilot_seats set enabled=true where slot=1")
            conn.execute("update billing.pilot_seats set user_id=%s where slot=2", (self.all_seats[4].account,))
            conn.execute("delete from public.trainers where user_id=%s", (self.four[2].account,))
            conn.execute("insert into public.trainers values (%s,%s)", (uuid4(), self.four[3].account))
        result = check_roster(self.pg, self.four)
        self.assertFalse(result["ready"])
        self.assertCountEqual(result["issues"], ["control_not_closed", "seat_enabled:1", "account_mismatch:2",
                                                 "profile_mismatch:3", "profile_mismatch:4"])
        for seat in self.all_seats:
            for uid in (seat.account, seat.trainer, self.shared, self.second):
                self.assertNotIn(str(uid), json.dumps(result))
        with self.pg.connect() as conn:
            conn.execute("delete from billing.pilot_control")
        self.assertIn("control_not_closed", check_roster(self.pg, self.four)["issues"])

    def test_extra_missing_or_changed_trainer_membership_is_blocking(self):
        with self.pg.connect() as conn:
            conn.execute("delete from billing.memberships where user_id=%s and entity_id=%s",
                         (self.four[0].account, self.second))
            conn.execute("insert into billing.memberships values (%s,'trainer',%s,'reader')",
                         (self.second, self.four[1].account))
            conn.execute("update billing.memberships set permission='owner' where user_id=%s",
                         (self.four[2].account,))
        result = check_roster(self.pg, self.four)
        self.assertFalse(result["ready"])
        self.assertCountEqual(result["issues"], [f"grants_mismatch:{slot}" for slot in (1, 2, 3)])

    def test_rehearsal_suspend_one_stop_all_restart_preserves_invoice(self):
        self.assertTrue(check_roster(self.pg, self.four)["ready"])
        owner, reader = self.four[:2]
        doc = uuid4()
        # Separate operator action in the test only. The preflight has no writer.
        with self.pg.connect() as conn:
            conn.execute("""update billing.entities set print_identity='{"status":"ei","civil_name":"Alice Exemple"}',
                vat_number='FR00000000001',recovery_notice='Indemnité de 40 €',discount_notice='Sans escompte',
                penalty_notice='Taux BCE majoré de 10 points',training_certificate=true where id=%s""", (self.shared,))
            conn.execute("insert into billing.customers values (%s,%s,'Client fictif','Rue test',null,null)",
                         (self.shared, self.client))
            conn.execute("insert into billing.series values (%s,'TEST-',0,null)", (self.shared,))
            conn.execute("update billing.pilot_seats set enabled=true")
            conn.execute("update billing.pilot_control set enabled=true")
        content = {"service_date": str(date.today()), "due_date": str(date.today()+timedelta(days=30)),
                   "lines": [{"label": "Formation", "unit": "heure", "quantity": "2", "unit_price": "100",
                              "regime": "standard", "vat_rate": "20"}]}
        with self.pg.connect(role="authenticated", user=owner.account) as conn:
            conn.execute("select billing.save_draft(%s,%s,%s,0,%s,'invoice',null,%s)",
                         (self.shared, doc, uuid4(), self.client, Jsonb(content)))
            issued = conn.execute("select billing.issue_simulation(%s,%s,%s,1)", (self.shared, doc, uuid4())).fetchone()[0]
            self.assertEqual(issued["number"], "TEST-1")

        def read(seat):
            with self.pg.connect(role="authenticated", user=seat.account) as conn:
                return conn.execute("select billing_api.document(%s,%s)", (self.shared, doc)).fetchone()[0]

        before = read(owner)
        self.assertIsNotNone(before)
        self.assertEqual(read(reader), before)
        self.assertIsNone(read(self.all_seats[4]))
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_seats set enabled=false where slot=1")
        self.assertIsNone(read(owner))
        self.assertEqual(read(reader), before)
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_control set enabled=false")
        for seat in self.all_seats:
            self.assertIsNone(read(seat))
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_control set enabled=true")
        self.assertIsNone(read(owner))
        self.assertEqual(read(reader), before)
        with self.pg.connect() as conn:
            conn.execute("update billing.pilot_seats set enabled=true where slot=1")
            self.assertEqual(conn.execute("select last_value from billing.series where entity_id=%s",
                                          (self.shared,)).fetchone(), (1,))
        self.assertEqual(read(owner), before)
        self.assertIsNone(read(self.all_seats[4]))
