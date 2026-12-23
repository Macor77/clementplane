"""Private, local worker for issued simulation documents, never a browser upload."""
import hashlib
from pathlib import Path
import shutil
import subprocess


def _worker(conn):
    if conn.info.host != "127.0.0.1" or conn.info.hostaddr != "127.0.0.1":
        raise ValueError("Local fixture required")
    conn.execute("set local role billing_pdf_worker")


def render(source):
    child = subprocess.run(
        [shutil.which("node") or "node", "--max-old-space-size=256",
         str(Path(__file__).with_name("render-archive.mjs"))],
        input=source, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        env={}, check=True, timeout=30,
    )
    pdf = child.stdout
    if not pdf.startswith(b"%PDF-") or not pdf.endswith(b"%%EOF") or len(pdf)>8*1024*1024:
        raise ValueError("Invalid rendering")
    return pdf


def process_pdf(connect, entity):
    with connect() as conn:
        _worker(conn)
        job = conn.execute("select billing.reserve_pdf(%s)", (entity,)).fetchone()[0]
    if job is None:
        return "idle"
    source = job["source"].encode("utf-8")
    if str(entity) != job["entity"] or hashlib.sha256(source).hexdigest() != job["sha256"]:
        raise ValueError("Inconsistent archive")
    try:
        pdf = render(source)
    except (ValueError, OSError, subprocess.SubprocessError):
        pdf = None
    with connect() as conn:
        _worker(conn)
        ok = conn.execute("select billing.finish_pdf(%s,%s,%s,%s,%s)",
                          (entity, job["document"], job["lease"], job["sha256"], pdf)).fetchone()[0]
    if not ok:
        return "stale"
    return "stored" if pdf else "retry"


def run_local_worker(connect, entities, stop, interval=1):
    """Poll only the explicit issuer list of the disposable fixture."""
    issuers = tuple(dict.fromkeys(entities))
    if not issuers or interval < 0.1:
        raise ValueError("Invalid PDF worker schedule")
    while not stop.is_set():
        for entity in issuers:
            if stop.is_set():
                return
            process_pdf(connect, entity)
        stop.wait(interval)
