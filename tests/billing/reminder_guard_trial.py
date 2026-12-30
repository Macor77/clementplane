"""Targeted reminder SQL trial for PostgreSQL binaries without libxml/pgcrypto.

Uses the real access policies, immutable journal, balances, pilot restrictions
and latest reminder function. It does NOT validate the full billing schema,
UBL generation, encrypted bank accounts, the durable pilot or real delivery.
The ordinary test_foundation suite still runs these cases against ALL lots in CI.

PYTHONPATH=tests/billing BILLING_TEST_PGBIN=/path/to/postgres/bin \\
    python3 tests/billing/reminder_guard_trial.py
"""
from pathlib import Path
import tempfile
import unittest

import cluster
from test_foundation import BillingTest


def run():
    source = cluster.DDL
    with tempfile.TemporaryDirectory(prefix="cp-reminder-ddl-") as temporary:
        selected = Path(temporary)
        for path in sorted(source.glob("*.sql")):
            number = int(path.name[:3])
            if (number <= 13 and number != 9) or path.name in (
                "032_reminder_review.sql", "042_private_pilot.sql"
            ):
                (selected / path.name).write_text(path.read_text())
        # Only metadata needed by the shared fixture setup and role named in
        # the genuine pilot revocations. No function or permission is mocked.
        (selected / "031_fixture_metadata.sql").write_text(
            "alter table billing.entities add column print_identity jsonb not null default '{}';"
            "create role billing_report_worker nologin;"
        )
        cluster.DDL = selected
        try:
            names = [
                "test_reminder_uses_visible_history_and_amount",
                "test_recent_reminder_requires_exact_review_and_never_dispatches",
                "test_reminder_review_is_serialized_between_two_tabs",
                "test_old_reminder_does_not_require_recent_acknowledgement",
                "test_reminder_review_keeps_membership_and_actor_isolation",
            ]
            return unittest.TextTestRunner(verbosity=2).run(
                unittest.TestSuite(BillingTest(name) for name in names)
            ).wasSuccessful()
        finally:
            cluster.DDL = source


if __name__ == "__main__":
    raise SystemExit(0 if run() else 1)
