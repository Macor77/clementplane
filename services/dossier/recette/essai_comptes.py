"""Private VPS trial, using the public Auth endpoint and the normal dossier HTTP handlers."""
import argparse
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
from uuid import uuid4

PROJECT = "https://hctvkynrgmnxjynbncdi.supabase.co"
BASE = Path(__file__).resolve().parents[1]
AGREEMENT = "22e76cf1b2a7de623577e74b2306c28aca4b73d0fbd33fba91455b3796c43c15"
FINAL_TRIAL = "622fab29e330"
FINAL_USERS = {
    "formateur": "d0c605ee-3c96-48d9-ae89-8af21f2ac951",
    "of": "2aeff041-b2a3-406e-8afb-a8a6fbecc96d",
}
FINAL_KEY = "prod-2026-12-02-7aa4d21e"
FINAL_PORTAL_FINGERPRINT = "4dbc633973a298eb9800fca5fddc8bd3911d6f08177c07bf3cbf3a8866156ec5"
# One blank PDF page. The API image deliberately has no PDF parser.
BLANK_PDF = (
    b"%PDF-1.4\n1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n"
    b"2 0 obj\n<</Type/Pages/Count 1/Kids[3 0 R]>>\nendobj\n"
    b"3 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Resources<<>>>>\nendobj\n"
    b"xref\n0 4\n0000000000 65535 f\r\n0000000009 00000 n\r\n"
    b"0000000054 00000 n\r\n0000000105 00000 n\r\n"
    b"trailer\n<</Size 4/Root 1 0 R>>\nstartxref\n184\n%%EOF\n"
)


def address(trial, role):
    return f"recette-dossier-{trial}-{role}@example.invalid"


def exercise(call, owner, manager, trial, pdf):
    # The synthetic owner may share only with the dedicated synthetic organization.
    overview = call("overview", {}, owner).json()
    partners = overview["partners"]
    if len(partners) != 1 or partners[0]["name"] != "OF de recette " + trial:
        raise ValueError("Rattachement a l'organisme fictif non confirme.")
    org = partners[0]["id"]
    if overview["agreement"]["sha256"] != AGREEMENT:
        raise ValueError("Version de l'annexe inattendue.")
    call("inbox", {"org": org}, manager)
    call("accept-agreement", {"sha256": AGREEMENT, "accepted": True}, owner)
    doc, version, share = (str(uuid4()) for _ in range(3))
    saved = shared = revoked = False
    try:
        # Even if the response is lost, the operator can locate this trial's exact objects.
        print("Essai", trial, "document", doc, "partage", share, flush=True)
        call("upload", {"doc": doc, "request": version, "kind": "autre", "title": "PDF de recette " + trial,
                        "expiry_mode": "none", "file": base64.b64encode(pdf).decode()}, owner)
        saved = True
        own = {"doc": doc, "version": version, "download": True}
        if call("file", own, owner).content != pdf:
            raise ValueError("PDF du formateur different.")
        target = dict(own, org=org, share=share)
        call("file", target, manager, 404)
        call("share", {"request": share, "docs": [doc], "org": org}, owner)
        shared = True
        inbox = call("inbox", {"org": org}, manager).json()
        if not any(row["id"] == share for row in inbox):
            raise ValueError("Partage absent de la boite de l'organisme.")
        if call("file", target, manager).content != pdf:
            raise ValueError("PDF de l'organisme different.")
        call("revoke", {"share": share}, owner)
        revoked = True
        call("file", target, manager, 404)
    finally:
        try:
            if shared and not revoked:
                call("revoke", {"share": share}, owner)
        finally:
            if saved:
                call("delete", {"doc": doc, "previous": version}, owner)
    print("Depot, partage, telechargement identique et refus apres revocation verifies.", flush=True)
    print("PDF fictif supprime. SHA-256 du PDF :", hashlib.sha256(pdf).hexdigest(), flush=True)


def run_application(payload, project=PROJECT):
    import pikepdf

    trial = payload["trial"]
    os.environ.update(SUPABASE_URL=project, SUPABASE_PUBLISHABLE_KEY=payload["public_key"],
                      DOSSIER_DB_TRANSPORT="postgrest", DOSSIER_ENABLED="1", DOSSIER_MAIL_MODE="off",
                      DOSSIER_WEB_ORIGIN="https://recette.example.invalid", DOSSIER_SCANNER_SOCKET="/run/dossier/validator.sock",
                      DOSSIER_CURRENT_KEY_ID="recette-" + trial, DOSSIER_FILE_KEYS=json.dumps({"recette-" + trial: payload["aes"]}),
                      DOSSIER_HMAC_KEY=payload["hmac"], DOSSIER_AGREEMENT_SHA256=AGREEMENT)
    out = io.BytesIO()
    with pikepdf.Pdf.new() as pdf:
        pdf.add_blank_page()
        pdf.save(out)
    authenticated_exercise(payload, project, trial, out.getvalue())


def authenticated_exercise(passwords, project, trial, pdf, expected_users=None):
    import httpx
    from fastapi.testclient import TestClient
    sys.path.insert(0, "/srv/dossier")
    import api

    with httpx.Client(base_url=project, trust_env=False, follow_redirects=False, timeout=20,
                      headers={"apikey": os.environ["SUPABASE_PUBLISHABLE_KEY"]}) as auth, TestClient(api.app) as app:
        sessions = []
        try:
            for role in ("formateur", "of"):
                email = address(trial, role)
                result = auth.post("/auth/v1/token", params={"grant_type": "password"},
                                   json={"email": email, "password": passwords[role]})
                if result.status_code != 200:
                    raise ValueError(f"Connexion du compte fictif {role} refusee (HTTP {result.status_code}).")
                identity = result.json()
                sessions.append(identity["access_token"])
                if (identity["user"]["email"].lower() != email
                        or (expected_users and identity["user"]["id"] != expected_users[role])):
                    raise ValueError("Identite de recette inattendue.")

            def call(action, body, session, expected=200):
                response = app.post("/v1/" + action, json=body, headers={"Authorization": "Bearer " + session})
                if response.status_code != expected:
                    raise ValueError(f"{action} : HTTP {response.status_code}, attendu {expected}.")
                return response

            exercise(call, *sessions, trial, pdf)
        finally:
            failures = 0
            for session in sessions:
                try:
                    result = auth.post("/auth/v1/logout", params={"scope": "local"},
                                       headers={"Authorization": "Bearer " + session})
                    if not result.is_success:
                        failures += 1
                except httpx.HTTPError:
                    failures += 1
            if failures:
                raise ValueError(f"Fermeture a verifier pour {failures} session(s) de recette.")


def final_application():
    expected = dict(SUPABASE_URL=PROJECT, DOSSIER_ENABLED="0", DOSSIER_MAIL_MODE="off",
                    DOSSIER_DB_TRANSPORT="postgrest", DOSSIER_CURRENT_KEY_ID=FINAL_KEY,
                    DOSSIER_WEB_ORIGIN="https://www.clementplane.fr",
                    DOSSIER_GUEST_ORIGIN="https://dossiers.clementplane.fr",
                    DOSSIER_AGREEMENT_SHA256=AGREEMENT, DOSSIER_SCANNER_SOCKET="/run/dossier/validator.sock")
    if any(os.getenv(k) != v for k, v in expected.items()):
        raise ValueError("Configuration definitive fermee attendue.")
    keys = json.loads(os.environ["DOSSIER_FILE_KEYS"])
    fingerprint = hashlib.sha256(os.getenv("DOSSIER_API_GATEWAY_TOKEN", "").encode()).hexdigest()
    if (set(keys) != {FINAL_KEY} or len(base64.b64decode(keys[FINAL_KEY], validate=True)) != 32
            or not re.fullmatch(r"[a-f0-9]{64}", os.getenv("DOSSIER_HMAC_KEY", ""))
            or not re.fullmatch(r"sb_publishable_[a-zA-Z0-9_-]+", os.getenv("SUPABASE_PUBLISHABLE_KEY", ""))
            or fingerprint != FINAL_PORTAL_FINGERPRINT
            or os.getenv("DOSSIER_DSN") or os.getenv("DOSSIER_WORKER_GATEWAY_TOKEN")
            or not Path(expected["DOSSIER_SCANNER_SOCKET"]).is_socket()):
        raise ValueError("Configuration du portail ou validateur inattendue.")
    raw = sys.stdin.buffer.read(8193)
    if len(raw) > 8192:
        raise ValueError("Donnees d'essai trop longues.")
    passwords = json.loads(raw)
    if (not isinstance(passwords, dict) or passwords.keys() != FINAL_USERS.keys()
            or not all(isinstance(p, str) and p for p in passwords.values())):
        raise ValueError("Les deux identifiants de recette sont requis.")
    # This interpreter serves only in-process TestClient calls. The web server is a separate process.
    os.environ["DOSSIER_ENABLED"] = "1"
    authenticated_exercise(passwords, PROJECT, FINAL_TRIAL, BLANK_PDF, FINAL_USERS)


def checked_output(*args):
    return subprocess.check_output(args, text=True, timeout=30).strip()


def final_server():
    import fcntl
    if os.geteuid() != 0 or socket.gethostname().split(".")[0] != "clementplane-dossiers":
        raise ValueError("Le VPS documentaire de Marseille est requis.")
    with open("/run/lock/clementplane-preparer-dossier.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        project = "label=com.docker.compose.project=clementplane-antivirus"
        def container(service):
            ids = checked_output("docker", "ps", "-q", "--filter", project, "--filter",
                                 "label=com.docker.compose.service=" + service).splitlines()
            if len(ids) != 1:
                raise ValueError("Service indisponible : " + service)
            return ids[0]

        api, worker = container("api"), container("worker")
        def check_closed():
            if checked_output("docker", "port", api, "8000/tcp") != "127.0.0.1:8260":
                raise ValueError("Port local du portail inattendu.")
            status = checked_output("curl", "--max-time", "5", "--silent", "--noproxy", "*",
                                    "-o", "/dev/null", "-w", "%{http_code}", "-H", "Content-Type: application/json",
                                    "--data", "{}", "http://127.0.0.1:8260/v1/upload")
            if status != "404":
                raise ValueError("Le depot du service en fonctionnement doit etre ferme.")
            check = "import os,sys; sys.exit((os.getenv('DOSSIER_ENABLED'),os.getenv('DOSSIER_MAIL_MODE')) != ('0','off'))"
            subprocess.run(["docker", "exec", worker, "python", "-c", check], check=True)

        check_closed()
        # Only the public script travels in argv. Docker forwards passwords through stdin.
        source = '__file__ = "/srv/dossier/recette/essai_comptes.py"\n' + Path(__file__).read_text()
        try:
            code = subprocess.run(["docker", "exec", "-i", api, "python", "-c", source,
                                   "--application-definitive"]).returncode
            if code:
                raise ValueError("Essai definitif interrompu.")
        finally:
            check_closed()
        print("Deux sessions fermees. Depot du service ferme (404), envois desactives.")


def server(trial, recipient):
    if os.geteuid() != 0 or socket.gethostname().split(".")[0] != "clementplane-dossiers":
        raise ValueError("Le serveur de recette PulseHeberg est requis.")
    if not re.fullmatch(r"[a-f0-9]{12}", trial) or not re.fullmatch(r"age1[a-z0-9]{58}", recipient):
        raise ValueError("Parametres de recette invalides.")
    os.umask(0o077)
    credentials = Path("/etc/clementplane/dossier-prive/portal.env")
    public_key = Path("/etc/clementplane/dossier-backup/apikey").read_text().strip()
    if not credentials.is_file() or not re.fullmatch(r"sb_publishable_[a-zA-Z0-9_-]+", public_key):
        raise ValueError("Le raccordement du portail est requis.")
    validators = checked_output("docker", "ps", "-q", "--filter", "label=com.docker.compose.project=clementplane-antivirus",
                                "--filter", "label=com.docker.compose.service=validator").splitlines()
    if len(validators) != 1:
        raise ValueError("Validateur du VPS indisponible.")
    mounts = json.loads(checked_output("docker", "inspect", "--format", "{{json .Mounts}}", validators[0]))
    volumes = [m for m in mounts if m["Destination"] == "/run/dossier" and m["Type"] == "volume"]
    if len(volumes) != 1 or not (Path(volumes[0]["Source"]) / "validator.sock").is_socket():
        raise ValueError("Socket du scanner indisponible.")
    image = "clementplane-recette-privee:" + trial
    subprocess.run(["docker", "build", "--quiet", "--target", "validator", "-t", image, str(BASE)], check=True)
    # Retain this run's test-only identities across an interrupted terminal.
    run = Path("/run/clementplane-recette-privee") / trial
    run.mkdir(parents=True, mode=0o700, exist_ok=True)
    state = run / "fictif.json"
    if not state.exists():
        values = {k: secrets.token_urlsafe(32) for k in ("formateur", "of", "hmac")}
        values.update(trial=trial, aes=base64.b64encode(secrets.token_bytes(32)).decode())
        with tempfile.NamedTemporaryFile(dir=run) as f:
            f.write(json.dumps(values).encode())
            f.flush()
            os.fsync(f.fileno())
            try:
                os.link(f.name, state)
            except FileExistsError:
                pass
    values = json.loads(state.read_text())
    envelope = subprocess.run(["age", "-r", recipient], input=json.dumps(
        {k: values[k] for k in ("trial", "formateur", "of")}).encode(), capture_output=True, check=True).stdout
    print("Transmets cette ligne chiffree pour preparer les deux comptes fictifs :", flush=True)
    print("ESSAI " + base64.b64encode(envelope).decode(), flush=True)
    input("Apres confirmation que les comptes sont prets, appuie sur Entree : ")
    # Docker mounts this one public source file directly for its unprivileged user.
    entry = run / "essai.py"
    shutil.copyfile(Path(__file__), entry)
    entry.chmod(0o444)
    cmd = ["docker", "run", "--rm", "-i", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
           "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=64m", "--memory=384m", "--env-file", str(credentials),
           "-v", volumes[0]["Name"]+":/run/dossier:ro", "-v", str(entry)+":/srv/essai.py:ro",
           image, "python", "/srv/essai.py", "--application"]
    subprocess.run(cmd, input=json.dumps(dict(values, public_key=public_key)).encode(), check=True)
    state.unlink()
    entry.unlink()
    run.rmdir()
    subprocess.run(["docker", "image", "rm", image], check=True, stdout=subprocess.DEVNULL)


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--definitif"]:
            final_server()
        elif sys.argv[1:] == ["--application-definitive"]:
            final_application()
        elif sys.argv[1:] == ["--application"]:
            run_application(json.load(sys.stdin))
        else:
            parser = argparse.ArgumentParser()
            parser.add_argument("trial")
            parser.add_argument("recipient")
            args = parser.parse_args()
            server(args.trial, args.recipient)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        raise SystemExit("Essai interrompu. " + str(error)) from None
