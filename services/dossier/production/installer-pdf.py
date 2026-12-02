#!/usr/bin/env python3
"""Mettre à jour le contrôle des PDF du VPS documentaire et vérifier le dépôt avant écriture."""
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

PROJECT = "clementplane-antivirus"
REF = "a6b76603186b17971d25aa1d6fc4f72f986faaa2"
RELEASE = Path("/opt/clementplane-dossier/releases") / REF
CONF = Path("/etc/clementplane/dossier-ferme")
PROD = Path("/etc/clementplane/dossier-production")
SOCKETS = PROJECT + "_sockets"
# Both images start with the reviewed code, including the previous PWA fix.
OLD = {
    "validator": {"validator.py": "7088ac74ac7cc9368882c01a9935ff36125d55bb77d5d12a8bacbe656dde4bee",
                  "scanner.py": "d598ac7f6824ec7be69a9375671bbb2b1c98461d9768c10e9665117febe15163"},
    "api": {"owner.py": "d15443f4c2a46237a5a27e0098e1bc284fbf082ca91265749a304aef7c6e3049"},
}
NEW = {
    "validator": {"validator.py": "1776982549db1a54a2464249e550c142248c5304aebc7ee06f850501a90429b7", "scanner.py": "ef4a8c4c0e5db924336ae0bec3ebe75301e8d3995eedc4c7a3b24f6028bb779e"},
    "api": {"owner.py": "b7c6b508f82f15b6341448871eece906478d6111d1e2c50a568cd1ffaf303075"},
}
PWA = "12206f68c59c4cd0078a546733939683980b6dcd51864f775e94686057eb7697"
# The compatible-copy release is layered on the installed PDF v2 images.
# Its rollback keeps v2's acceptance of ordinary PDFs and HTTPS links.
COPY_BASE = {
    "validator": NEW["validator"],
    "api": {**NEW["api"], "api.py": PWA,
            "gateway.py": "84e19390a658163765ffdc3a3df48940465b7a1d24180228b6cc06adc4348d3c"},
}
COPY_NEW = {
    "validator": {
        "validator.py": "a445d98f6b4811ffe2abf089bc701eea7129860f8711832cba92af7d6d1bc67d",
        "scanner.py": "b1b0f69bc04fc391562e73616fc0db34b2bc8adbc9326b48c15e20e382668fde",
    },
    "api": {
        "owner.py": "c6c0415b3caaad0677662206181bc35687ecec77b17eba7ef620e9e27f8a093a",
        "api.py": "6ab4c323391ea4e11b0edebcc570fc1f7b8f361c544603a09b0fbd58579d9b92",
        "gateway.py": "a0a0f98d9d22f4c47168f212f3b382797c3243767e0f77a712abfa936aa91198",
    },
}
ROLE = '{{index .Config.Labels "com.docker.compose.project"}} {{index .Config.Labels "com.docker.compose.service"}}'
MOUNT = '{{range .Mounts}}{{if eq .Destination "/run/dossier"}}{{.Name}} {{.RW}}{{end}}{{end}}'


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


def inspect(role, fmt):
    return docker("inspect", "-f", fmt, f"{PROJECT}-{role}-1")


def image_id(tag):
    return docker("image", "ls", "--no-trunc", "--quiet", tag)


def check_image(image, role, files):
    expected = dict(files)
    if role == "api":
        expected.setdefault("api.py", PWA)
    paths = ["/srv/dossier/" + name for name in expected]
    output = docker("run", "--rm", "--network", "none", "--read-only",
                    "--entrypoint", "sha256sum", image, *paths)
    for line, path in zip(output.splitlines(), paths, strict=True):
        require(line.split() == [expected[Path(path).name], path], "Empreinte de l’image inattendue.")


def prepare(role, revision, compatible_copy=False):
    name = f"{PROJECT}-{role}"
    if compatible_copy:
        before, after = name + ":avant-copie-pdf-v1", name + ":copie-pdf-v1"
        initial, update = COPY_BASE[role], COPY_NEW[role]
    else:
        before, after = name + ":avant-pdf-v1", name + ":pdf-v2"
        initial, update = OLD[role], NEW[role]
    current, original, candidate = [image_id(tag) for tag in (name + ":latest", before, after)]
    require(re.fullmatch(r"sha256:[0-9a-f]{64}", current), "Image locale introuvable : " + name)
    present = docker("ps", "-aq", "--no-trunc", "--filter", f"name=^/{name}-1$")
    if present:
        require(inspect(role, ROLE) == f"{PROJECT} {role}", "Conteneur inattendu : " + role)
    if not original:
        require(present and inspect(role, "{{.Image}}") == current and not candidate,
                "Image initiale introuvable : " + name)
        check_image(current, role, initial)
        docker("tag", current, before)
        original = current
    else:
        check_image(original, role, initial)
    known = (original, candidate)
    require(current in known and (not present or inspect(role, "{{.Image}}") in known),
            "État local d’image inconnu : " + role)
    if revision and not candidate:
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            for file, digest in update.items():
                source = directory / file
                url = f"https://raw.githubusercontent.com/Macor77/clementplane/{revision}/services/dossier/{file}"
                subprocess.run(["curl", "-qfsS", "--proto", "=https", "--max-time", "35",
                                url, "-o", source], check=True)
                require(hashlib.sha256(source.read_bytes()).hexdigest() == digest,
                        "Empreinte du fichier incorrecte : " + file)
                source.chmod(0o644)
            files = " ".join(update)
            (directory / "Dockerfile").write_text(f"FROM {before}\nCOPY {files} /srv/dossier/\n")
            subprocess.run(["docker", "build", "--pull=false", "--network=none", "-t", after, temp], check=True)
        candidate = image_id(after)
    if candidate:
        layers = "{{json .RootFS.Layers}}"
        previous = json.loads(docker("image", "inspect", "-f", layers, original))
        updated = json.loads(docker("image", "inspect", "-f", layers, candidate))
        require(updated[:-1] == previous, "Origine de l’image incorrecte : " + role)
        check_image(candidate, role, update)
    return original, candidate


# Both programs only handle fixtures in RAM. The portal exercises its real scanner
# socket and ClamAV through scan_file(), the last step before document persistence.
MAKE_PDF = """
import base64, io, json, pikepdf
fixtures = []
for kind in ("simple", "vue", "lien", "long"):
    with pikepdf.Pdf.new() as pdf:
        page = pdf.add_blank_page()
        if kind == "simple":
            page.obj.Contents = pdf.make_stream(b"0.3 g 50 50 240 80 re f")
        if kind == "vue":
            pdf.Root.OpenAction = pikepdf.Array([page.obj, pikepdf.Name.Fit])
        if kind == "lien":
            link = pikepdf.Dictionary(Type=pikepdf.Name.Annot, Subtype=pikepdf.Name.Link,
                                      Rect=pikepdf.Array([10, 10, 100, 30]),
                                      A=pikepdf.Dictionary(S=pikepdf.Name.URI, URI="https://example.org"))
            page.obj.Annots = pikepdf.Array([pdf.make_indirect(link)])
        if kind == "long":
            for _ in range(100):
                pdf.add_blank_page()
        out = io.BytesIO()
        pdf.save(out)
        fixtures.append(base64.b64encode(out.getvalue()).decode())
print(json.dumps(fixtures))
"""
CHECK_PDF = """
import base64, json, sys
from fastapi import HTTPException
from owner import scan_file
patched = sys.argv[1] == "yes"
for sample, accept in zip(json.load(sys.stdin), (True, patched, patched, False), strict=True):
    try:
        mime, content = scan_file({"file": sample})
    except HTTPException as error:
        if accept or error.status_code != 422:
            raise SystemExit("Contrôle du témoin indisponible ou comportement inattendu.")
        if patched and error.detail != "Ce PDF dépasse la limite de 100 pages par document.":
            raise SystemExit("Motif de refus inattendu.")
    else:
        if not accept or mime != "application/pdf" or content != base64.b64decode(sample):
            raise SystemExit("Le témoin PDF ne correspond pas.")
"""

# An unsigned synthetic PDF with an outdated final cross-reference pointer.
# Prepare it in RAM through the portal, then feed only the returned copy to the
# normal upload scanner. Neither operation creates a document or sends mail.
CHECK_COMPATIBLE_COPY = r"""
import base64, json, re, sys
from owner import CompatibleCopyAvailable, prepare_compatible_copy, scan_file
source = base64.b64decode(json.load(sys.stdin)[0])
source, changed = re.subn(rb"(startxref\s+)\d+(\s+%%EOF\s*)\Z", rb"\g<1>0\2", source)
if changed != 1:
    raise SystemExit("Témoin de structure inattendu.")
encoded = base64.b64encode(source).decode()
try:
    scan_file({"file": encoded})
except CompatibleCopyAvailable:
    pass
else:
    raise SystemExit("Le PDF témoin devrait nécessiter une copie compatible.")
prepared = prepare_compatible_copy({"source_file": encoded})
copy = base64.b64decode(prepared["file"], validate=True)
preview = base64.b64decode(prepared["preview"], validate=True)
if (prepared["pages"] != 1 or copy == source or not copy.startswith(b"%PDF-")
        or not preview.startswith(b"\xff\xd8") or not preview.endswith(b"\xff\xd9")):
    raise SystemExit("Copie ou aperçu du témoin incorrect.")
mime, accepted = scan_file({"file": prepared["file"]})
if mime != "application/pdf" or accepted != copy:
    raise SystemExit("La copie compatible a échoué au contrôle de dépôt.")
"""


def check_runtime(role):
    if role == "validator":
        require(inspect(role, MOUNT) == f"{SOCKETS} true" and
                inspect(role, "{{.HostConfig.NetworkMode}} {{.HostConfig.ReadonlyRootfs}}") == "none true",
                "Confinement ou montage du validateur inattendu.")
    else:
        bindings = json.loads(inspect(role, "{{json .HostConfig.PortBindings}}"))
        require(bindings == {"8000/tcp": [{"HostIp": "127.0.0.1", "HostPort": "8260"}]} and
                inspect(role, MOUNT) == f"{SOCKETS} false", "Port ou montage du portail inattendu.")


def verify(active, patched, compatible_copy=False):
    for role in ("validator", "api"):
        check_runtime(role)
    for attempt in range(25):
        connection = HTTPConnection("127.0.0.1", 8260, timeout=2)
        try:
            for origin in ("https://app.clementplane.fr", "https://www.clementplane.fr"):
                connection.request("POST", "/v1/overview", body="{}", headers={
                    "Origin": origin, "Content-Type": "application/json",
                })
                response = connection.getresponse()
                require(response.status == (401 if active else 404) and
                        response.getheader("Access-Control-Allow-Origin") == origin,
                        "Accès anonyme ou origine inattendus.")
                response.read()
            # Uvicorn may still be starting just after Compose has returned.
            docker("exec", PROJECT + "-validator-1", "python", "-c",
                   "import socket; s=socket.socket(socket.AF_UNIX); s.connect('/run/dossier/validator.sock'); s.close()")
            break
        except (OSError, HTTPException, subprocess.CalledProcessError):
            if attempt == 24:
                raise
            time.sleep(1)
        finally:
            connection.close()
    fixture = docker("exec", PROJECT + "-validator-1", "python", "-c", MAKE_PDF)
    subprocess.run(["docker", "exec", "-i", PROJECT + "-api-1", "python", "-c",
                    CHECK_PDF, "yes" if patched else "no"], input=fixture, text=True, check=True)
    if compatible_copy:
        subprocess.run(["docker", "exec", "-i", PROJECT + "-api-1", "python", "-c",
                        CHECK_COMPATIBLE_COPY], input=fixture, text=True, check=True)


def install(revision, compatible_copy=False):
    require(os.geteuid() == 0 and socket.gethostname().split(".")[0] == "clementplane-dossiers",
            "VPS documentaire requis.")
    os.umask(0o077)
    lock = open("/run/lock/clementplane-preparer-dossier.lock", "w")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    stable = {}
    for role in ("worker", "clamd", "signatures"):
        require(inspect(role, ROLE) == f"{PROJECT} {role}", "Service inattendu : " + role)
        stable[role] = inspect(role, "{{.Id}} {{.State.Running}}")
        require(stable[role].endswith(" true"), "Service arrêté : " + role)
    mode = docker("exec", PROJECT + "-worker-1", "python", "-c",
                  'import os; print(os.environ["DOSSIER_ENABLED"], os.environ["DOSSIER_MAIL_MODE"])')
    require(mode in ("1 live", "0 off"), "Mode du worker inattendu.")
    active = mode == "1 live"
    os.environ.update(DOSSIER_API_ENV_FILE=str(PROD / "portal.env"),
                      DOSSIER_WORKER_ENV_FILE=str(PROD / "worker.env"))
    paths = [RELEASE / "compose.yaml", RELEASE / "compose.gateway.yaml",
             CONF / "ferme.yaml", CONF / "brevo-worker.yaml"]
    if active:
        paths.append(CONF / "services-ouverts.yaml")
    compose = ["compose", "--project-directory", RELEASE, "-p", PROJECT]
    for path in paths:
        compose.extend(["-f", path])
    docker(*compose, "config", "--quiet")
    if docker("ps", "-aq", "--filter", f"name=^/{PROJECT}-api-1$"):
        require(inspect("api", '{{index .Config.Labels "com.docker.compose.project.config_files"}}')
                == ",".join(map(str, paths)), "Configuration du portail inattendue.")
    for role in ("validator", "api"):
        if docker("ps", "-aq", "--filter", f"name=^/{PROJECT}-{role}-1$"):
            check_runtime(role)
    images = {role: prepare(role, revision, compatible_copy) for role in ("validator", "api")}

    def switch(patched):
        for role, (previous, candidate) in images.items():
            target = candidate if patched else previous
            name = f"{PROJECT}-{role}"
            if image_id(name + ":latest") != target:
                docker("tag", target, name + ":latest")
            present = docker("ps", "-aq", "--filter", f"name=^/{name}-1$")
            if not present or inspect(role, "{{.Image}} {{.State.Running}}") != target + " true":
                subprocess.run(["docker", *compose, "up", "-d", "--no-build",
                                "--no-deps", "--force-recreate", role], check=True)
            require(inspect(role, "{{.Image}}") == target, "Image active incorrecte : " + role)
        require(all(inspect(role, "{{.Id}} {{.State.Running}}") == state
                    for role, state in stable.items()), "Service annexe modifié.")
        if compatible_copy and patched:
            verify(active, True, compatible_copy=True)
        else:
            verify(active, patched or compatible_copy)

    try:
        switch(bool(revision))
    except BaseException:
        print("Vérification interrompue, rétablissement des deux images initiales.", file=sys.stderr)
        switch(False)
        raise
    if not revision:
        summary = "Images initiales restaurées."
    elif compatible_copy:
        summary = "Copie PDF et aperçu vérifiés avant dépôt. PDF témoins avec lien HTTPS acceptés à l’identique."
    else:
        summary = "PDF témoins acceptés à l’identique, y compris le lien HTTPS au clic."
    print(summary + " Limite de 100 pages vérifiée. Accès anonyme refusé. Worker et antivirus actifs.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--appliquer", metavar="COMMIT")
    mode.add_argument("--restaurer", action="store_true")
    parser.add_argument("--copie-compatible", action="store_true",
                        help="Installer la préparation des copies PDF, ou restaurer le contrôle PDF précédent.")
    args = parser.parse_args()
    require(args.appliquer is None or re.fullmatch(r"[a-f0-9]{40}", args.appliquer),
            "Révision Git complète requise.")
    for sig in (signal.SIGHUP, signal.SIGTERM):
        signal.signal(sig, lambda *_: sys.exit(1))
    try:
        install(args.appliquer, args.copie_compatible)
    except (OSError, HTTPException, subprocess.SubprocessError, RuntimeError) as error:
        sys.exit(f"Installation interrompue : {error}")
