#!/usr/bin/env python3
"""Appliquer la correction à la seule API du VPS, ou restaurer son image locale."""
import argparse
import fcntl
import hashlib
from http.client import HTTPConnection, HTTPException
import json
import os
from pathlib import Path
import re
import signal
import socket
import subprocess
import sys
import tempfile
import time

REF = "a6b76603186b17971d25aa1d6fc4f72f986faaa2"
OLD = "4f2aa6c8f3d4ffadd0a515e55e5fdb25a090b794a25803b628b0008aaad38664"
NEW = "12206f68c59c4cd0078a546733939683980b6dcd51864f775e94686057eb7697"
PROJECT = "clementplane-antivirus"
TAG = f"{PROJECT}-api"
BEFORE, AFTER = f"{TAG}:avant-origines-pwa", f"{TAG}:origines-pwa-v1"
API, WORKER = f"{TAG}-1", f"{PROJECT}-worker-1"
MODULE = "/srv/dossier/api.py"
RELEASE = Path("/opt/clementplane-dossier/releases") / REF
CONF = Path("/etc/clementplane/dossier-ferme")
PROD = Path("/etc/clementplane/dossier-production")


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def image_id(tag):
    return docker("image", "ls", "--no-trunc", "--quiet", tag)


def inspect(name, template):
    return docker("inspect", "-f", template, name)


def module_hash(image):
    return docker("run", "--rm", "--network", "none", "--read-only", "--entrypoint",
                  "sha256sum", image, MODULE).split()[0]


def verify_http(enabled, patched):
    for attempt in range(20):
        try:
            for origin in ("www", "app"):
                domain = f"https://{origin}.clementplane.fr"
                allow = origin == "www" or patched
                connection = HTTPConnection("127.0.0.1", 8260, timeout=2)
                try:
                    connection.request("OPTIONS", "/v1/overview", headers={
                        "Origin": domain, "Access-Control-Request-Method": "POST",
                        "Access-Control-Request-Headers": "authorization,content-type",
                    })
                    response = connection.getresponse()
                    require((response.status, response.getheader("Access-Control-Allow-Origin"))
                            == ((200, domain) if allow else (400, None)), "Réponse CORS inattendue.")
                    response.read()
                    connection.request("POST", "/v1/overview", body="{}", headers={
                        "Origin": domain, "Content-Type": "application/json",
                    })
                    response = connection.getresponse()
                    expected = (401 if allow else 403) if enabled else 404
                    require(response.status == expected and response.getheader("Access-Control-Allow-Origin")
                            == (domain if allow else None), f"Accès anonyme inattendu (HTTP {response.status}).")
                finally:
                    connection.close()
            return
        except (OSError, HTTPException):
            if attempt == 19:
                raise
            time.sleep(1)


def install(revision):
    require(os.geteuid() == 0 and socket.gethostname().split(".")[0] == "clementplane-dossiers",
            "VPS documentaire requis.")
    os.umask(0o077)
    lock = open("/run/lock/clementplane-preparer-dossier.lock", "w")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    os.environ.update(DOSSIER_API_ENV_FILE=str(PROD / "portal.env"),
                      DOSSIER_WORKER_ENV_FILE=str(PROD / "worker.env"))
    identity = '{{index .Config.Labels "fr.clementplane.preparation"}} {{index .Config.Labels "com.docker.compose.project"}} {{index .Config.Labels "com.docker.compose.service"}}'
    require(inspect(WORKER, identity) == f"ferme-{REF} {PROJECT} worker", "Worker inattendu.")
    worker_id = inspect(WORKER, "{{.Id}}")
    state = docker("exec", WORKER, "python", "-c",
                   'import os; print(os.environ["DOSSIER_ENABLED"], os.environ["DOSSIER_MAIL_MODE"])')
    require(state in ("1 live", "0 off"), "Mode du worker inattendu.")
    active = state == "1 live"
    files = [RELEASE / "compose.yaml", RELEASE / "compose.gateway.yaml",
             CONF / "ferme.yaml", CONF / "brevo-worker.yaml"]
    if active:
        files.append(CONF / "services-ouverts.yaml")
    compose = ["compose", "--project-directory", RELEASE, "-p", PROJECT]
    for path in files:
        compose.extend(["-f", path])
    docker(*compose, "config", "--quiet")
    current = image_id(TAG + ":latest")
    original, candidate = image_id(BEFORE), image_id(AFTER)
    require(re.fullmatch(r"sha256:[0-9a-f]{64}", current), "Image locale de l’API introuvable.")
    exists = docker("ps", "-aq", "--no-trunc", "--filter", f"name=^/{API}$")
    if exists:
        require(inspect(API, identity) == f"ferme-{REF} {PROJECT} api", "Conteneur API inattendu.")
        config_files = inspect(API, '{{index .Config.Labels "com.docker.compose.project.config_files"}}')
        require(config_files == ",".join(map(str, files)), "La configuration de l’API diffère de celle attendue.")
    if not original:
        require(exists and inspect(API, "{{.Image}}") == current and not candidate
                and module_hash(current) == OLD, "L’image initiale vérifiée est requise.")
        docker("tag", current, BEFORE)
        original = current
    require(module_hash(original) == OLD and current in (original, candidate), "État local d’image inconnu.")
    if exists:
        require(inspect(API, "{{.Image}}") in (original, candidate), "Image du conteneur API inattendue.")
    if revision and not candidate:
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            source = directory / "api.py"
            subprocess.run(["curl", "-qfsS", "--max-time", "35", "--proto", "=https",
                            f"https://raw.githubusercontent.com/Macor77/clementplane/{revision}/services/dossier/api.py",
                            "-o", source], check=True)
            require(hashlib.sha256(source.read_bytes()).hexdigest() == NEW, "Empreinte du correctif incorrecte.")
            source.chmod(0o644)
            (directory / "Dockerfile").write_text(f"FROM {BEFORE}\nCOPY api.py {MODULE}\n")
            subprocess.run(["docker", "build", "--pull=false", "--network=none", "-t", AFTER, tmp], check=True)
        candidate = image_id(AFTER)
    if candidate:
        layers = "{{json .RootFS.Layers}}"
        previous = json.loads(docker("image", "inspect", "-f", layers, original))
        updated = json.loads(docker("image", "inspect", "-f", layers, candidate))
        require(updated[:-1] == previous and module_hash(candidate) == NEW,
                "L’image corrigée ne correspond pas à l’image initiale.")
    target = candidate if revision else original

    def switch(image):
        docker("tag", image, TAG + ":latest")
        subprocess.run(["docker", *compose, "up", "-d", "--no-build", "--no-deps", "--force-recreate", "api"], check=True)

    def verify(image):
        require(inspect(API, "{{.Image}}") == image and inspect(WORKER, "{{.Id}} {{.State.Running}}")
                == f"{worker_id} true", "Identité ou état des conteneurs inattendu.")
        require(docker(*compose, "port", "api", "8000") == "127.0.0.1:8260",
                "Adresse d’écoute de l’API inattendue.")
        mounts = '{{range .Mounts}}{{if eq .Destination "/run/dossier"}}{{.Name}} {{.RW}}{{end}}{{end}}'
        require(inspect(API, mounts) == f"{PROJECT}_sockets false", "Montage du validateur inattendu.")
        verify_http(active, image == candidate)

    if exists and inspect(API, "{{.Image}}") == target and current == target and inspect(API, "{{.State.Running}}") == "true":
        verify(target)
    else:
        try:
            switch(target)
            verify(target)
        except BaseException:
            print("Bascule interrompue. Rétablissement de l’image initiale.", file=sys.stderr)
            switch(original)
            verify(original)
            raise
    print(("API corrigée" if revision else "Image API initiale restaurée")
          + (", accès anonyme refusé, worker actif." if active else ", dépôt et envois fermés."))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--appliquer", metavar="COMMIT")
    mode.add_argument("--restaurer", action="store_true")
    args = parser.parse_args()
    require(args.appliquer is None or re.fullmatch(r"[a-f0-9]{40}", args.appliquer), "Révision Git complète requise.")
    for sig in (signal.SIGHUP, signal.SIGTERM):
        signal.signal(sig, lambda *_: sys.exit(1))
    try:
        install(args.appliquer)
    except (OSError, subprocess.SubprocessError, HTTPException) as error:
        sys.exit(f"Installation interrompue : {error}")
