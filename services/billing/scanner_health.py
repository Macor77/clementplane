"""Read-only local check for the private ClamAV service.

Check the *loaded* daily version and a consistent snapshot of FreshClam's
three files. This is a periodic operator check, never part of a file upload.
It does not establish a successful download or authenticate upstream signatures.
ClamAV/FreshClam remain responsible for publisher verification.
"""
import argparse
import asyncio
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import tarfile
import zlib

BASES = ("main", "bytecode", "daily")
MAX_AGE = 48 * 3600
RELOAD_GRACE = 300  # Two 120-second SelfCheck periods plus one minute.
MAX_DATABASE = 512 << 20


@dataclass(frozen=True)
class Health:
    code: int
    reason: str
    loaded: int | None = None
    available: int | None = None
    age_seconds: int | None = None


def _snapshot(directory):
    if not stat.S_ISDIR(directory.lstat().st_mode):
        raise ValueError()
    found = {}
    for path in directory.iterdir():
        name = path.stem.lower()
        if name not in BASES or path.suffix.lower() not in (".cvd", ".cld"):
            continue
        info = path.lstat()
        if (name in found or path.name != path.name.lower() or not stat.S_ISREG(info.st_mode)
                or not 512 < info.st_size <= MAX_DATABASE):
            raise ValueError()
        found[name] = (path, info.st_dev, info.st_ino, info.st_size, info.st_ctime_ns)
    if found.keys() != set(BASES):
        raise ValueError()
    return found


def _header(line):
    fields = line.rstrip(b" \x00").split(b":")
    if len(fields) != 9 or fields[0] != b"ClamAV-VDB":
        raise ValueError()
    if any(not re.fullmatch(rb"[0-9]{1,12}", fields[i]) or not int(fields[i]) for i in (2, 3, 4, 8)):
        raise ValueError()
    # CLD updates can replace the two outer CVD checksum/signature fields.
    return fields[:5] + fields[7:]


def _verify_payload(stream, base, header):
    # CVD and CLD contain a tar payload and a corresponding <base>.info
    # manifest. Read every member without extracting files. Some official
    # archives end at the last padded member without a tar end marker.
    actual = {}
    expected = {}
    names = set()
    budget = MAX_DATABASE
    while block := stream.read(512):
        if len(block) != 512:
            raise ValueError()
        if block == bytes(512):
            padding = stream.read(65537)
            if len(padding) % 512 or any(padding):
                raise ValueError()
            break
        item = tarfile.TarInfo.frombuf(block, "ascii", "strict")
        name = item.name
        size = item.size
        budget -= 512 + size
        if (budget < 0 or len(names) >= 4096 or not item.isfile() or size < 0
                or name in names or "/" in name):
            raise ValueError()
        names.add(name)
        if name == base + ".info":
            if size > 1 << 20:
                raise ValueError()
            rows = stream.read(size).splitlines()
            if len(rows) < 3 or _header(rows[0]) != header or not rows[-1].startswith(b"DSIG:"):
                raise ValueError()
            for row in rows[1:-1]:
                key, length, digest = row.decode("ascii").split(":")
                if key in expected or not length.isdecimal():
                    raise ValueError()
                expected[key] = (int(length), digest)
        else:
            checksum = hashlib.sha256()
            remaining = size
            while remaining:
                chunk = stream.read(min(remaining, 1 << 18))
                if not chunk:
                    raise ValueError()
                checksum.update(chunk)
                remaining -= len(chunk)
            if name != "COPYING":
                actual[name] = (size, checksum.hexdigest())
        if stream.read(-size % 512) != bytes(-size % 512):
            raise ValueError()
    if not expected or actual != expected:
        raise ValueError()


def _inspect(directory):
    snapshot = _snapshot(directory)
    for name in BASES:
        path = snapshot[name][0]
        # FreshClam can replace files between the inventory and the open.
        # Do not follow a replacement symlink or block on a non-file.
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as source:
            info = os.fstat(source.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_ino != snapshot[name][2]:
                raise ValueError()
            header = _header(source.read(512))
            if source.peek(2).startswith(b"\x1f\x8b"):
                with gzip.GzipFile(fileobj=source) as stream:
                    _verify_payload(stream, name, header)
            elif path.suffix == ".cld":
                _verify_payload(source, name, header)
            else:
                raise ValueError()
        if name == "daily":
            version, issued = int(header[2]), int(header[-1])
    return snapshot, version, issued


async def probe(directory, clamd, *, now=None):
    """Call with an absolute database directory and an async clamd(command).

    Only code 0 means ready. Code 1 is a short pending reload, 2 a failure.
    No retry state is written. On Linux the daily file's change time limits
    the reload grace; signature freshness always comes from the database.
    """
    folder = Path(directory)
    try:
        if await asyncio.wait_for(clamd(b"PING"), 3) != b"PONG":
            return Health(2, "scanner_unavailable")
    except (OSError, EOFError, asyncio.LimitOverrunError):
        return Health(2, "scanner_unavailable")
    try:
        if not folder.is_absolute():
            raise ValueError()
        snapshot, available, issued = await asyncio.to_thread(_inspect, folder)
    except (OSError, EOFError, ValueError, tarfile.TarError, zlib.error):
        return Health(2, "invalid_database")
    try:
        raw = await asyncio.wait_for(clamd(b"VERSION"), 3)
        if not isinstance(raw, bytes) or len(raw) > 256:
            raise ValueError()
        engine, number, date = raw.decode("ascii").split("/")
        if not re.fullmatch(r"ClamAV [0-9][0-9a-zA-Z.+~-]*", engine) or not re.fullmatch(r"[1-9][0-9]{0,11}", number):
            raise ValueError()
        loaded = int(number)
        stamp = datetime.strptime(date, "%a %b %d %H:%M:%S %Y").replace(tzinfo=timezone.utc)
    except (OSError, EOFError, asyncio.LimitOverrunError):
        return Health(2, "scanner_unavailable")
    except (ValueError, OverflowError):
        return Health(2, "invalid_version")
    try:
        if _snapshot(folder) != snapshot:
            return Health(2, "database_changed")
    except (OSError, ValueError):
        return Health(2, "database_changed")
    current = (now or datetime.now(timezone.utc)).timestamp()
    age = current - stamp.timestamp()
    details = (loaded, available, int(age))
    if min(age, current - issued) < 0:
        return Health(2, "future", *details)
    if max(age, current - issued) > MAX_AGE:
        return Health(2, "stale", *details)
    if loaded < available and stamp.timestamp() <= issued:
        elapsed = current - snapshot["daily"][-1] / 1e9
        if 0 <= elapsed < RELOAD_GRACE:
            return Health(1, "reload_pending", *details)
    if loaded != available or stamp.timestamp() != issued:
        return Health(2, "version_mismatch", *details)
    return Health(0, "ready", *details)


async def _query(path, command):
    if not path.is_absolute() or not stat.S_ISSOCK(path.lstat().st_mode):
        raise OSError()
    reader, writer = await asyncio.open_unix_connection(str(path), limit=256)
    try:
        writer.write(b"z" + command + b"\0")
        await writer.drain()
        return (await reader.readuntil(b"\0"))[:-1]
    finally:
        writer.close()
        await writer.wait_closed()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, default=Path("/var/lib/clamav"))
    parser.add_argument("--socket", type=Path, default=Path("/run/dossier/clamd.sock"))
    args = parser.parse_args(argv)
    result = asyncio.run(probe(args.database, lambda cmd: _query(args.socket, cmd)))
    print(json.dumps(asdict(result), separators=(",", ":")))
    return result.code


if __name__ == "__main__":
    raise SystemExit(main())
