"""Install the first production configuration from a GnuPG-decrypted archive on SSH stdin."""
import base64
import binascii
import fcntl
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import socket
import stat
import sys
import tempfile


ROOT = Path("/etc/clementplane")
PRODUCTION = ROOT / "dossier-production"
KEY_ID = "prod-2026-12-02-7aa4d21e"
PROJECT = "https://hctvkynrgmnxjynbncdi.supabase.co"
AGREEMENT = "22e76cf1b2a7de623577e74b2306c28aca4b73d0fbd33fba91455b3796c43c15"


def private_file(path):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), encoding="ascii") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o600:
            raise ValueError()
        return stream.read(8192)


def installation(archive, directory, api_key):
    if archive["format"] != "clementplane-dossier-cles-v1" or archive["DOSSIER_CURRENT_KEY_ID"] != KEY_ID:
        raise ValueError()
    keys, secret = archive["DOSSIER_FILE_KEYS"], archive["DOSSIER_HMAC_KEY"]
    if set(keys) != {KEY_ID} or not re.fullmatch(r"[a-f0-9]{64}", secret):
        raise ValueError()
    encoded = keys[KEY_ID]
    aes = base64.b64decode(encoded, validate=True)
    if len(aes) != 32 or base64.b64encode(aes).decode("ascii") != encoded:
        raise ValueError()
    witness = base64.b64decode(archive["verification"]["hmac_temoin"], validate=True)
    if not hmac.compare_digest(witness, hmac.digest(secret.encode("ascii"), b"sauvegarde:clementplane-v1", "sha256")):
        raise ValueError()
    if not re.fullmatch(r"sb_publishable_[a-zA-Z0-9_-]+", api_key):
        raise ValueError()
    common = dict(DOSSIER_ENABLED="0", DOSSIER_MAIL_MODE="off", DOSSIER_DB_TRANSPORT="postgrest",
                  DOSSIER_WEB_ORIGIN="https://www.clementplane.fr", DOSSIER_GUEST_ORIGIN="https://dossiers.clementplane.fr",
                  SUPABASE_URL=PROJECT, SUPABASE_PUBLISHABLE_KEY=api_key, DOSSIER_HMAC_KEY=secret)
    targets = {
        "portal": ("DOSSIER_API_GATEWAY_TOKEN", dict(DOSSIER_FILE_KEYS=json.dumps(keys, separators=(",", ":")),
                  DOSSIER_CURRENT_KEY_ID=KEY_ID, DOSSIER_AGREEMENT_SHA256=AGREEMENT)),
        "worker": ("DOSSIER_WORKER_GATEWAY_TOKEN", {}),
    }
    exists = directory.exists()
    if exists:
        info = directory.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o700:
            raise ValueError()
    fingerprints = {}
    with tempfile.TemporaryDirectory(dir=directory.parent) as temp:
        pending = Path(temp) / "configuration"
        pending.mkdir(mode=0o700)
        for role, (variable, extra) in targets.items():
            path = directory / (role + ".env")
            fields = common | extra
            if exists:
                # Refuse to alter a configuration that was rotated, activated or otherwise edited.
                stored = dict(line.split("=", 1) for line in private_file(path).splitlines())
                token = stored.pop(variable)
                if stored != fields or not re.fullmatch(r"[a-f0-9]{64}", token):
                    raise ValueError()
            else:
                token = secrets.token_hex(32)
                fields[variable] = token
                with (pending / path.name).open("x", encoding="ascii") as output:
                    output.write("".join(f"{key}={value}\n" for key, value in fields.items()))
                    output.flush()
                    os.fsync(output.fileno())
            fingerprints[role] = hashlib.sha256(token.encode("ascii")).hexdigest()
        if fingerprints["portal"] == fingerprints["worker"]:
            raise ValueError()
        if not exists:
            pending.rename(directory)
    return fingerprints


def main():
    if os.geteuid() != 0 or socket.gethostname().split(".")[0] != "clementplane-dossiers":
        raise ValueError()
    os.umask(0o077)
    raw = sys.stdin.buffer.read(8193)
    if len(raw) > 8192:
        raise ValueError()
    archive = json.loads(raw)
    with Path("/run/lock/clementplane-configuration-dossier.lock").open("a") as lock:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        api_key = (ROOT / "dossier-backup/apikey").read_text(encoding="ascii").strip()
        fingerprints = installation(archive, PRODUCTION, api_key)
    print("Configuration de production preparee en mode ferme. Empreintes publiques :")
    for role, fingerprint in fingerprints.items():
        print(role, fingerprint)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, TypeError, KeyError, AttributeError, binascii.Error):
        sys.exit("Configuration interrompue. Verifier l'archive et les fichiers existants. Aucune valeur privee affichee.")
