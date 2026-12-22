"""Offline health checks with synthetic archives and a scripted local socket."""
import asyncio
from contextlib import redirect_stdout
from datetime import datetime, timedelta, timezone
import gzip
import hashlib
from io import BytesIO, StringIO
import json
from pathlib import Path
import tarfile
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import AsyncMock, patch

from services.billing import scanner_health as health


def database(base, version, issued, *, compressed=True, damaged=False):
    """Minimal ClamAV-shaped test data, never loaded as an actual rule."""
    data = b"fixture" * 150
    key = base + ".txt"
    stamp = str(int(issued.timestamp()))
    prefix = f"ClamAV-VDB:test:{version}:1:90"
    manifest = (f"{prefix}:X:X:test:{stamp}\n"
                f"{key}:{len(data)}:{hashlib.sha256(data).hexdigest()}\nDSIG:fixture\n").encode()
    buf = BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as archive:
        for name, payload in [(base + ".info", manifest), (key, b"x" + data[1:] if damaged else data)]:
            item = tarfile.TarInfo(name)
            item.size = len(payload)
            archive.addfile(item, BytesIO(payload))
        size = archive.offset
    body = buf.getvalue()[:size]
    header = f"{prefix}:X:X:test:{stamp}".encode().ljust(512)
    return header + (gzip.compress(body) if compressed else body)


def version(number, issued):
    return f"ClamAV 1.4.3/{number}/{issued:%a %b %d %H:%M:%S %Y}".encode()


class ScannerHealthTest(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.db = Path(folder.name)
        self.now = datetime.now(timezone.utc).replace(microsecond=0)
        self.issued = self.now - timedelta(hours=2)
        self.daily = self.db / "daily.cvd"
        self.daily.write_bytes(database("daily", 50, self.issued))
        # The main and bytecode archives have independent release schedules.
        for base in ("main", "bytecode"):
            (self.db / (base + ".cvd")).write_bytes(database(base, 1, self.now - timedelta(days=120)))

    def check(self, code, reason, *, ping=b"PONG", reply=None, now=None):
        calls = []

        async def clamd(command):
            calls.append(command)
            if command == b"PING":
                response = ping
            else:
                self.assertEqual(command, b"VERSION")
                response = version(50, self.issued) if reply is None else reply
            if isinstance(response, Exception):
                raise response
            return response

        result = asyncio.run(health.probe(self.db, clamd, now=now or self.now))
        self.assertIn(calls, ([b"PING"], [b"PING", b"VERSION"]))
        self.assertEqual((result.code, result.reason), (code, reason))
        return result

    def test_compressed_and_uncompressed_databases(self):
        result = self.check(0, "ready")
        self.assertEqual((result.loaded, result.available, result.age_seconds), (50, 50, 7200))
        self.daily.unlink()
        for compressed in (True, False):
            with self.subTest(compressed=compressed):
                (self.db / "daily.cld").write_bytes(database("daily", 50, self.issued, compressed=compressed))
                self.check(0, "ready")

    def test_missing_ambiguous_or_invalid_files(self):
        other = self.db / "daily.cld"
        other.write_bytes(self.daily.read_bytes())
        self.check(2, "invalid_database")
        other.unlink()
        self.daily.unlink()
        self.check(2, "invalid_database")
        self.daily.symlink_to(self.db / "main.cvd")
        self.check(2, "invalid_database")
        self.daily.unlink()
        good = database("daily", 50, self.issued)
        for data in (b"", good[:513], good[:-1], good[512:], database("daily", 50, self.issued, damaged=True),
                     database("main", 50, self.issued), good.replace(b":50:1:", b":51:1:", 1)):
            with self.subTest(length=len(data)):
                self.daily.write_bytes(data)
                self.check(2, "invalid_database")
        self.daily.unlink()
        other.write_bytes(database("daily", 50, self.issued, compressed=False)[:-50])
        self.check(2, "invalid_database")

    def test_loaded_and_available_freshness_checked_independently(self):
        cutoff = self.issued + timedelta(hours=48)
        self.check(0, "ready", now=cutoff)
        self.check(2, "stale", now=cutoff + timedelta(seconds=1))
        self.check(2, "future", reply=version(50, self.now + timedelta(seconds=1)))
        self.check(2, "stale", reply=version(49, self.now - timedelta(hours=50)))
        self.daily.write_bytes(database("daily", 51, self.now + timedelta(seconds=1)))
        self.check(2, "future")
        self.daily.write_bytes(database("daily", 49, self.now - timedelta(hours=50)))
        self.check(2, "stale")

    def test_update_pending_then_late_and_recovered(self):
        previous = version(49, self.issued - timedelta(hours=3))
        changed = datetime.fromtimestamp(self.daily.stat().st_ctime, timezone.utc)
        self.check(1, "reload_pending", reply=previous, now=changed + timedelta(seconds=1))
        late = changed + timedelta(seconds=301)
        self.check(2, "version_mismatch", reply=previous, now=late)
        self.check(2, "version_mismatch", reply=version(51, self.issued))
        self.check(2, "version_mismatch", reply=version(50, self.issued - timedelta(seconds=1)))
        self.check(0, "ready", now=late)

    def test_startup_outage_and_malformed_replies(self):
        for unavailable in (b"", b"ERROR", FileNotFoundError(), TimeoutError(), ConnectionResetError()):
            self.check(2, "scanner_unavailable", ping=unavailable)
        self.check(2, "scanner_unavailable", reply=asyncio.IncompleteReadError(b"", 1))
        self.check(2, "scanner_unavailable", reply=TimeoutError())
        for data in (b"", b"ClamAV 1.4.3", b"ClamAV 1.4.3/50/invalid", b"\xff", version(0, self.issued)):
            self.check(2, "invalid_version", reply=data)
        self.check(0, "ready")

    def test_files_replaced_during_check(self):
        async def clamd(command):
            if command == b"PING":
                return b"PONG"
            self.daily.unlink()
            return version(50, self.issued)
        result = asyncio.run(health.probe(self.db, clamd))
        self.assertEqual((result.code, result.reason), (2, "database_changed"))

    def test_cli_reports_only_health_and_never_opens_tcp(self):
        path = self.db / "offline.sock"
        args = ["--database", str(self.db), "--socket", str(path)]
        with patch.object(asyncio, "open_connection", side_effect=AssertionError), redirect_stdout(StringIO()) as out:
            self.assertEqual(health.main(args), 2)
        self.assertNotIn(str(path), out.getvalue())
        self.assertEqual(json.loads(out.getvalue())["reason"], "scanner_unavailable")
        with patch.object(health, "_query", new=AsyncMock(side_effect=[b"PONG", version(50, self.issued)])) as query, \
                redirect_stdout(StringIO()) as out:
            self.assertEqual(health.main(args), 0)
        self.assertEqual([call.args for call in query.await_args_list], [(path, b"PING"), (path, b"VERSION")])
        self.assertEqual(json.loads(out.getvalue())["available"], 50)
