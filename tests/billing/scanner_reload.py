"""Optional, offline ClamAV SelfCheck rehearsal. Run in an isolated Linux test environment.

Start a disposable daemon with an undated rule. Supply the official local
CVDs to its private directory, then observe the automatic reload in place.
No network downloads, daemon control commands, clock overrides or restarts.
"""
import asyncio
from io import BytesIO
import os
import time
from unittest.mock import patch

from PIL import Image

from scan_lab import ScannerLab
from services.billing.evidence import Refusal
from services.billing.scanner_health import RELOAD_GRACE, probe
from services.dossier import scanner


def version():
    return asyncio.run(asyncio.wait_for(scanner.clamd(b"VERSION"), 3))


def run():
    official = ScannerLab()
    if not official.official:
        raise RuntimeError("Local official CVDs required in BILLING_TEST_CLAM_DEFINITIONS")
    # Only the constructor needs the default, undated test rule. No source
    # file in the supplied directory is modified, and no daemon runs there.
    with patch.dict(os.environ):
        del os.environ["BILLING_TEST_CLAM_DEFINITIONS"]
        lab = ScannerLab()

    with lab:
        original = lab.process
        db = lab.folder / "db"

        def unchanged():
            if lab.process is not original or original.poll() is not None or lab.age is not None:
                raise RuntimeError("Expected the same live daemon and an unmodified clock")

        unchanged()
        initial = asyncio.run(probe(db, scanner.clamd))
        if initial.reason != "invalid_database" or b"/" in version():
            raise AssertionError("Expected the undated test rule only")
        image = BytesIO()
        Image.new("RGB", (16, 16), "white").save(image, "PNG")
        data = image.getvalue()
        try:
            lab.scan(data, "image/png")
        except Refusal as error:
            if error.status != 503 or lab.verdicts:
                raise AssertionError("Unexpected refusal before reload") from error
        else:
            raise AssertionError("Undated definitions allowed an upload")
        print("Dépôt fermé sans base datée. HTTP 503.", flush=True)

        stage = lab.folder / "incoming"
        stage.mkdir()
        official.install_definitions(stage)
        # Verify the copies before handing them over. A valid inventory
        # leaves only the currently undated daemon version to reject.
        if asyncio.run(probe(stage, scanner.clamd)).reason != "invalid_version":
            raise RuntimeError("Expected three complete CVDs and the undated daemon")
        for name in ("main.cvd", "bytecode.cvd", "daily.cvd"):
            (stage / name).replace(db / name)
        (db / "trial.ndb").unlink()
        started = time.monotonic()
        while time.monotonic() - started < RELOAD_GRACE:
            unchanged()
            if b"/" in version():
                break
            time.sleep(5)
        else:
            raise TimeoutError("ClamAV did not load the supplied databases automatically")

        status = asyncio.run(probe(db, scanner.clamd))
        elapsed = round(time.monotonic() - started)
        if status.code != 0 or status.loaded != status.available:
            raise RuntimeError("Scanner not ready after reload: " + status.reason)
        if lab.scan(data, "image/png") is not True or lab.verdicts != [b"stream: OK"]:
            raise AssertionError("Expected the original image to pass after reload")
        lab.check_eicar()
        unchanged()
        print(f"PASS · Même moteur, daily {status.loaded} vérifiée après {elapsed} s, "
              "PNG accepté et témoin EICAR détecté puis refusé.")


if __name__ == "__main__":
    run()
