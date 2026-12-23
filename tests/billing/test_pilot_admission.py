"""No additional seat should be granted to a stale or partially initialized account."""
from dataclasses import replace
import json
import unittest
from unittest.mock import patch

import psycopg

from cluster import Cluster
import pilot_admission
from pilot_series import initialize_series
from test_pilot_continuity import PilotLedger


class AdmissionTest(PilotLedger, unittest.TestCase):
    def setUp(self):
        pg = Cluster()
        self.addCleanup(pg.close)
        pg.start()
        pg.install()
        self.initialize_pilot(pg)
        self.prepare_owner(1)
        self.set_seats(True, 1)
        self.set_control(True)
        self.populate(1)
        self.first = self.ledger(1)
        self.prepare_owner(2, initialize=False)

    def admit(self, *, seats=None, plan=None, slot=2, active=(1,)):
        return pilot_admission.admit_owner(
            self.pg, self.seats if seats is None else seats, plan or self.plans[1], slot=slot, active=active)

    def assert_pending(self):
        with self.pg.connect() as conn:
            self.assertEqual(conn.execute("select enabled from billing.pilot_control").fetchall(), [(True,)])
            self.assertEqual(conn.execute("select slot,enabled from billing.pilot_seats order by slot").fetchall(),
                             [(1, True), (2, False)])
            self.assertEqual(conn.execute("select entity_id,last_value from billing.series").fetchall(),
                             [(self.plans[0].entity, 1)])
            self.assertEqual(conn.execute("""select count(*) from billing.access_history
                where change='series.INSERT'""").fetchone(), (1,))
        self.assertEqual(self.ledger(1), self.first)

    def test_only_one_approved_issuer_can_join(self):
        other = self.seats[1]
        plan = self.plans[1]
        self.assertEqual(initialize_series(self.pg, plan)["issues"], ["pilot_not_closed"])
        for kwargs, code in (
            ({"slot": True}, "invalid_selection"),
            ({"slot": 3}, "invalid_selection"),
            ({"active": ()}, "invalid_selection"),
            ({"active": (1, 1)}, "invalid_selection"),
            ({"active": (1, 2)}, "invalid_selection"),
            ({"active": (True,)}, "invalid_selection"),
            ({"seats": []}, "cohort_size"),
            ({"seats": [self.seats[0], other, other]}, "duplicate_approval"),
            ({"plan": self.plans[0]}, "independent_owner_required"),
            ({"plan": replace(plan, issuer_confirmed=False)}, "issuer_confirmation_required"),
            ({"plan": replace(plan, expected_next="QA-0002")}, "next_mismatch"),
            ({"seats": [self.seats[0], replace(other, grants=((plan.entity, "reader"),))]},
             "independent_owner_required"),
        ):
            with self.subTest(reason=code):
                self.assertEqual(self.admit(**kwargs), {"admitted": False, "issues": [code]})
        self.assert_pending()
        self.set_control(False)
        self.assertIn("control_not_open", self.admit()["issues"])
        self.set_control(True)
        self.set_seats(False, 1)
        self.assertIn("seat_disabled:1", self.admit()["issues"])
        self.set_seats(True, 1)
        self.assert_pending()

    def test_in_progress_or_committed_permission_change_blocks_admission(self):
        with self.pg.connect() as writer:
            writer.execute("update billing.memberships set permission='reader' where user_id=%s",
                           (self.seats[1].account,))
            self.assertEqual(self.admit(), {"admitted": False, "issues": ["concurrent_change"]})
        self.assertEqual(self.admit(), {"admitted": False, "issues": ["grants_mismatch:2"]})
        self.assert_pending()

    def test_interruption_after_series_and_seat_rolls_back_both(self):
        observe = pilot_admission._observe

        def stop_after_update(conn, expected, active):
            if 2 in active:
                self.assertEqual(conn.execute("select count(*) from billing.series").fetchone(), (2,))
                self.assertEqual(conn.execute("select count(*) from billing.pilot_seats where enabled").fetchone(), (2,))
                raise psycopg.Error(str(self.seats[1].account))
            return observe(conn, expected, active)

        with patch("pilot_admission._observe", side_effect=stop_after_update):
            result = self.admit()
        self.assertEqual(result, {"admitted": False, "issues": ["check_unavailable"]})
        self.assertNotIn(str(self.seats[1].account), json.dumps(result))
        self.assert_pending()
        with patch("pilot_admission._observe", side_effect=[[], ["permissions_mismatch:2"]]):
            self.assertEqual(self.admit(), {"admitted": False, "issues": ["permissions_mismatch:2"]})
        self.assert_pending()
        self.assertTrue(self.admit()["admitted"])
        self.assertEqual(self.ledger(1), self.first)
