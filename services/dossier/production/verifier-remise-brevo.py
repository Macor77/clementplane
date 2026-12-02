"""Tester une invitation et un code sur la seule boîte autorisée, service fermé."""
import fcntl
import hashlib
import os
from pathlib import Path
import secrets
import socket
import stat
import subprocess
import sys
from uuid import NAMESPACE_URL, uuid4, uuid5


MAILBOX_SHA256 = "bbd296f3d8e483d158cb9c6b65035810423cdb1dd886249352cec379526c1fa4"
TRIAL = "dossier-remise-20261202"
STATE = Path("/var/lib/clementplane-recette-brevo-20261202")
WORKER = "clementplane-antivirus-worker-1"
LABELS = {"invite": "Invitation", "code": "Code"}
OUTCOMES = {
    "accepted": "accepté par Brevo",
    "failed": "refusé par Brevo",
    "unknown": "résultat incertain, vérifier la boîte et les journaux Brevo avant toute reprise",
    "retry": "limité par Brevo, aucune nouvelle tentative automatique",
    "held": "retenu par le service d'envoi",
    "closed-check-failed": "configuration fermée ou clé absente, envoi interrompu",
}


def authorized(address):
    return hashlib.sha256(address.encode("utf-8")).hexdigest() == MAILBOX_SHA256


def worker_action(action, address):
    if (not authorized(address) or os.getenv("DOSSIER_ENABLED") != "0"
            or os.getenv("DOSSIER_MAIL_MODE") != "off" or not os.getenv("BREVO_API_KEY")):
        return "closed-check-failed"
    if action == "check":
        return "ready"
    if action not in LABELS:
        return "held"

    # Overrides affect only this short-lived process. The test never opens the production queue.
    os.environ.update(DOSSIER_MAIL_MODE="test", DOSSIER_TEST_MAILBOXES=address,
                      DOSSIER_HMAC_KEY=secrets.token_hex(32))
    from worker import deliver, format_message

    destination, subject, body = format_message(action, address, share=uuid4(), guest=True, nonce=uuid4())
    test_message = (destination, "[Essai dossier 02-12-2026] " + subject,
                    "Essai de remise Clementplane. Aucun dossier n’est associé à ce message.\n\n" + body)
    job = {"id": uuid5(NAMESPACE_URL, f"https://dossiers.clementplane.fr/{TRIAL}/{action}")}
    return deliver(job, test_message)


def contact_worker(action, address):
    program = Path(__file__).read_bytes()
    try:
        result = subprocess.run(
            ["docker", "exec", "-i", WORKER, "python", "-", "--worker", action, address],
            input=program, capture_output=True, timeout=30, check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return "unknown"
    outcome = result.stdout.strip().decode("ascii", errors="replace")
    if result.returncode == 0 and outcome in {*OUTCOMES, "ready"}:
        return outcome
    return "unknown"


def send_once(directory, directory_fd, action, address):
    path = directory / action
    try:
        handle = path.open("x", encoding="ascii")
    except FileExistsError:
        # A crash can leave an empty file, a reservation or a partial last line.
        contents = path.read_bytes()
        for state in OUTCOMES:
            if contents == f"reserved\n{state}\n".encode("ascii"):
                return state
        return "unknown"

    with handle:
        handle.write("reserved\n")
        handle.flush()
        os.fsync(handle.fileno())
        os.fsync(directory_fd)
        outcome = contact_worker(action, address)
        if outcome not in OUTCOMES:
            outcome = "unknown"
        handle.write(outcome + "\n")
        handle.flush()
        os.fsync(handle.fileno())
        return outcome


def run_trial(directory, address):
    if not authorized(address):
        sys.exit("Une seule adresse de recette est autorisée.")
    directory.mkdir(mode=0o700, exist_ok=True)
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        info = os.fstat(fd)
        if info.st_uid != os.geteuid() or stat.S_IMODE(info.st_mode) != 0o700:
            sys.exit("Répertoire de recette privé attendu.")
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        parent_fd = os.open(directory.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(parent_fd)
        finally:
            os.close(parent_fd)
        if contact_worker("check", address) != "ready":
            sys.exit("Le worker doit être disponible, fermé et muni de la clé Brevo.")
        for action, label in LABELS.items():
            outcome = send_once(directory, fd, action, address)
            print(f"{label} : {OUTCOMES[outcome]}.", flush=True)
            if outcome != "accepted":
                return 1
        return 0
    finally:
        os.close(fd)


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[0] == "-" and sys.argv[1] == "--worker":
        print(worker_action(sys.argv[2], sys.argv[3]))
    else:
        if len(sys.argv) != 2 or os.geteuid() != 0 or socket.gethostname().split(".")[0] != "clementplane-dossiers":
            sys.exit("Sur le VPS documentaire : python3 verifier-remise-brevo.py adresse-de-recette")
        os.umask(0o077)
        try:
            sys.exit(run_trial(STATE, sys.argv[1].strip().lower()))
        except BlockingIOError:
            sys.exit("Une vérification est déjà en cours.")
        except OSError:
            sys.exit("Contrôle interrompu. Les réservations d’envoi sont conservées.")
