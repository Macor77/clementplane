"""Start the isolated phone lab on Windows or Linux using only Python and Docker."""
import argparse
from contextlib import contextmanager, suppress
from http.client import HTTPConnection, HTTPException
from io import BytesIO
import os
from pathlib import Path
import re
import shutil
import socket
import struct
import subprocess
import tarfile
from threading import Thread

from phone_relay import LOOPBACK, Relay
import phone_usb
from phone_usb import PORT

ROOT = Path(__file__).resolve().parents[2]
ORIGIN = f"http://{LOOPBACK}:{PORT}"
# The builder never receives the checkout, application or SQL history.
BUILD = ("package.json", "package-lock.json", "tests/billing/phone.Dockerfile", "tests/billing/phone_relay.py")
# These sources arrive in temporary storage only after networking has been disabled.
SOURCES = (
    "package.json", "pwa.config.js", "index.html",
    "docs/sprints/v1.8.0/ANNEXE_DOSSIER_PROFESSIONNEL.md",
    "public/favicon.ico", "public/apple-touch-icon.png", "public/icons/clementplane-icon-*.png",
    "public/brand/clementplane-logo.svg", "public/brand/clementplane-logo-light.svg",
    "public/brand/clementplane-symbol.svg", "src/**/*.js", "src/**/*.jsx", "src/**/*.css",
    "src/billing/einvoiceArticle.html", "src/assets/react.svg", "services/billing/*.mjs",
    "services/billing/providers/brevo-fixture.mjs", "services/billing/evidence.py",
    "services/billing/providers/superpdp-events.mjs", "services/billing/providers/superpdp-movements.mjs",
    "services/billing/fixture_vault.py", "supabase/migrations/[0-9]*.sql",
    "supabase/operations/billing/[0-9]*.sql",
    *("tests/billing/" + name for name in (
        "phone_lab.py", "phone_usb.py", "phone_backend.py",
        "phone_build.mjs", "cluster.py", "test_replay.py", "clean_start.py", "evidence_lab.py",
        "test_gateway.py", "recovery_inventory.py", "replay/initial.sql", "replay/mission_invoice.sql",
    )),
)


def bundle(patterns, root=ROOT):
    buf = BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as archive:
        for pattern in patterns:
            files = sorted(root.glob(pattern))
            if not files:
                raise RuntimeError("Projet incomplet. Extrais toute l’archive avant de lancer l’essai.")
            for file in files:
                path = file.relative_to(root)
                if any(part.startswith(".") or part in ("__tests__", "node_modules") for part in path.parts):
                    continue
                if file.resolve() != file or not file.is_file():
                    raise RuntimeError("Source inattendue. Utilise une copie propre du projet.")
                data = file.read_bytes()
                entry = tarfile.TarInfo(path.as_posix())
                entry.size = len(data)
                archive.addfile(entry, BytesIO(data))
    return buf.getvalue()


def docker_command():
    docker = shutil.which("docker")
    if not docker:
        raise RuntimeError("Docker introuvable. Ouvre Docker Desktop en mode Linux puis relance l’essai.")
    endpoint = "npipe:////./pipe/docker_engine" if os.name == "nt" else "unix:///var/run/docker.sock"
    cli = [docker, "--host", endpoint]
    env = {k: v for k, v in os.environ.items() if not k.startswith(("DOCKER_", "BUILDX_", "BUILDKIT_"))}
    try:
        version = subprocess.run([*cli, "version", "--format", "{{.Server.Os}}/{{.Server.Arch}}"],
                                 env=env, capture_output=True, timeout=30, check=True)
    except (OSError, subprocess.SubprocessError):
        raise RuntimeError("Docker ne répond pas. Ouvre Docker Desktop, attends son démarrage puis réessaie.") from None
    if version.stdout.strip() != b"linux/amd64":
        raise RuntimeError("Cet essai nécessite Docker en mode conteneurs Linux sur PC x64.")
    print("Préparation de l’image locale. La première fois, le téléchargement peut prendre plusieurs minutes.", flush=True)
    built = subprocess.run([*cli, "build", "--builder", "default", "--quiet", "-f", "tests/billing/phone.Dockerfile", "-"],
                           env=env, input=bundle(BUILD), stdout=subprocess.PIPE, timeout=900)
    image = built.stdout.strip().decode("ascii", "ignore")
    if built.returncode or not re.fullmatch(r"sha256:[a-f0-9]{64}", image):
        raise RuntimeError("Préparation impossible. Vérifie la connexion, l’espace libre et la copie du projet.")
    command = [*cli, "run", "--rm", "-i", "--network", "none", "--log-driver=none", "--read-only", "--cap-drop=ALL",
               "--security-opt=no-new-privileges", "--tmpfs", "/tmp:rw,mode=1777",
               "--tmpfs", "/var/lib/postgresql/data", "--user", "postgres", image]
    return command, env


@contextmanager
def serve(command, env):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        if os.name == "nt":
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        else:
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            listener.bind((LOOPBACK, PORT))
        except OSError:
            raise RuntimeError(f"Le port {PORT} est indisponible sur ce poste. Ferme l’autre essai avant de relancer.") from None
        print("Démarrage des deux comptes fictifs…", flush=True)
        sources = bundle(SOURCES)
        with subprocess.Popen(command, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as proc:
            relay = Relay(proc.stdout, proc.stdin)
            receiver = Thread(target=relay.read, daemon=True)
            receiver.start()
            try:
                proc.stdin.write(struct.pack("!I", len(sources)) + sources)
                proc.stdin.flush()
                relay.expect(b"ready", 220)
                listener.listen(24)
                Thread(target=relay.accept, args=(listener,), daemon=True).start()
                yield relay
            finally:
                with suppress(OSError):
                    listener.shutdown(socket.SHUT_RDWR)
                listener.close()
                with suppress(OSError):
                    proc.stdin.close()  # EOF stops the isolated services and discards both accounts.
                try:
                    proc.wait(timeout=25)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    raise RuntimeError("Arrêt non confirmé. Vérifie les conteneurs actifs dans Docker Desktop.") from None
                receiver.join(timeout=3)
            if proc.returncode:
                raise RuntimeError("Serveur interrompu. Vérifie Docker Desktop avant de recommencer.")


def check(relay):
    connection = HTTPConnection(LOOPBACK, PORT, timeout=5)
    try:
        connection.request("POST", "/__lab/choose/0", headers={"Origin": "https://invalid.example", "X-Phone-Lab": "choose"})
        if connection.getresponse().status != 403:
            raise RuntimeError("Origine externe acceptée par erreur.")
    finally:
        connection.close()
    relay.seat(False)
    relay.seat(True)
    env = {k: os.environ[k] for k in ("PATH", "HOME", "PLAYWRIGHT_CHROMIUM_EXECUTABLE") if k in os.environ}
    subprocess.run(["node", "tests/billing/mobile_lab.mjs", "relay"], cwd=ROOT, timeout=180, check=True,
                   env={**env, "CP_LAB_ORIGIN": ORIGIN})


def main():
    parser = argparse.ArgumentParser(description="Essai Android local dans Docker")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--usb", action="store_true", help="Relier automatiquement le téléphone via ADB")
    mode.add_argument("--check", action="store_true", help="Contrôle Linux avec Chromium, sans téléphone")
    args = parser.parse_args()
    try:
        cable = phone_usb.Cable() if args.usb else None
        with serve(*docker_command()) as relay:
            if args.check:
                check(relay)
            else:
                phone_usb.operate(cable, ORIGIN, relay.seat, False)
        print("Essai terminé. Serveur local arrêté.")
    except KeyboardInterrupt:
        raise SystemExit("Essai interrompu.") from None
    except RuntimeError as error:
        raise SystemExit(str(error)) from None
    except (OSError, HTTPException, subprocess.SubprocessError):
        raise SystemExit("Essai impossible. Vérifie le démarrage de Docker et les prérequis puis réessaie.") from None


if __name__ == "__main__":
    main()
