"""One bounded pass on the isolated billing database, independent from any browser."""
import json
from decimal import Decimal
from pathlib import Path
import shutil
import subprocess

from psycopg.types.json import Jsonb


def _worker(conn):
    if conn.info.host != "127.0.0.1" or conn.info.hostaddr != "127.0.0.1":
        raise ValueError("Local fixture required")
    conn.execute("set local role billing_report_worker")


def reserve(connect, entity):
    with connect() as conn:
        _worker(conn)
        # Never round amounts by routing PostgreSQL decimals through a Python float.
        raw = conn.execute("select billing.reserve_report(%s)::text", (entity,)).fetchone()[0]
        return json.loads(raw, parse_float=lambda v: format(Decimal(v).normalize(), "f")) if raw else None


def calculate(job):
    payload = {key:job[key] for key in ("entity","day","rows")}
    child = subprocess.run(
        [shutil.which("node") or "node", str(Path(__file__).with_name("report-day.mjs"))],
        input=json.dumps(payload).encode(), stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL, env={}, check=True, timeout=30,
    )
    draft = json.loads(child.stdout)
    if draft.get("date") != job["day"] or type(draft.get("ready")) is not bool:
        raise ValueError("Invalid daily report")
    return draft


def finish(connect, job, draft):
    args = (job["entity"],job["day"],job["revision"],job["lease"],
            Jsonb(draft) if draft is not None else None)
    with connect() as conn:
        _worker(conn)
        return conn.execute("select billing.finish_report(%s,%s,%s,%s,%s)",args).fetchone()[0]


def process_day(connect, entity):
    job = reserve(connect,entity)
    if job is None:
        return "idle"
    try:
        draft = calculate(job)
    except (ValueError, OSError, subprocess.SubprocessError):
        return "retry" if finish(connect,job,None) else "stale"
    if not finish(connect,job,draft):
        return "stale"
    return "prepared" if draft["ready"] else "review"


def drain(connect, entity, limit=40):
    """Call from the isolated operator process. Do not configure a network DSN here."""
    if not 1 <= limit <= 100:
        raise ValueError("Invalid batch size")
    results = []
    for _ in range(limit):
        result = process_day(connect,entity)
        if result == "idle":
            break
        results.append(result)
    return results


def run_local_worker(connect, entities, stop, interval=15):
    """Run only for the explicit fixture allowlist until the operator stops the loop."""
    issuers = tuple(dict.fromkeys(entities))
    if not issuers or interval < 1:
        raise ValueError("Invalid fixture schedule")
    while not stop.is_set():
        for entity in issuers:
            if stop.is_set():
                return
            drain(connect, entity, limit=10)
        stop.wait(interval)
