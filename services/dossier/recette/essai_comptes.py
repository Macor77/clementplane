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
        if shared and not revoked:
            call("revoke", {"share": share}, owner)
        if saved:
            call("delete", {"doc": doc, "previous": version}, owner)
    print("Depot, partage, telechargement identique et refus apres revocation verifies.", flush=True)
    print("PDF fictif supprime. SHA-256 du PDF :", hashlib.sha256(pdf).hexdigest(), flush=True)


def run_application(payload, project=PROJECT):
    import httpx
    import pikepdf
    from fastapi.testclient import TestClient

    trial = payload["trial"]
    os.environ.update(SUPABASE_URL=project, SUPABASE_PUBLISHABLE_KEY=payload["public_key"],
                      DOSSIER_DB_TRANSPORT="postgrest", DOSSIER_ENABLED="1", DOSSIER_MAIL_MODE="off",
                      DOSSIER_WEB_ORIGIN="https://recette.example.invalid", DOSSIER_SCANNER_SOCKET="/run/dossier/validator.sock",
                      DOSSIER_CURRENT_KEY_ID="recette-" + trial, DOSSIER_FILE_KEYS=json.dumps({"recette-" + trial: payload["aes"]}),
                      DOSSIER_HMAC_KEY=payload["hmac"], DOSSIER_AGREEMENT_SHA256=AGREEMENT)
    sys.path.insert(0, "/srv/dossier")
    import api

    out = io.BytesIO()
    with pikepdf.Pdf.new() as pdf:
        pdf.add_blank_page()
        pdf.save(out)
    with httpx.Client(base_url=project, trust_env=False, follow_redirects=False, timeout=20,
                      headers={"apikey": payload["public_key"]}) as auth, TestClient(api.app) as app:
        sessions = []
        try:
            for role in ("formateur", "of"):
                email = address(trial, role)
                result = auth.post("/auth/v1/token", params={"grant_type": "password"},
                                   json={"email": email, "password": payload[role]})
                if result.status_code != 200:
                    raise ValueError(f"Connexion du compte fictif {role} refusee (HTTP {result.status_code}).")
                identity = result.json()
                sessions.append(identity["access_token"])
                if identity["user"]["email"].lower() != email:
                    raise ValueError("Identite de recette inattendue.")

            def call(action, body, session, expected=200):
                response = app.post("/v1/" + action, json=body, headers={"Authorization": "Bearer " + session})
                if response.status_code != expected:
                    raise ValueError(f"{action} : HTTP {response.status_code}, attendu {expected}.")
                return response

            exercise(call, *sessions, trial, out.getvalue())
        finally:
            for session in sessions:
                result = auth.post("/auth/v1/logout", params={"scope": "local"}, headers={"Authorization": "Bearer " + session})
                if not result.is_success:
                    raise ValueError(f"Fermeture de session refusee (HTTP {result.status_code}).")


def checked_output(*args):
    return subprocess.check_output(args, text=True, timeout=30).strip()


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
        if sys.argv[1:] == ["--application"]:
            run_application(json.load(sys.stdin))
        else:
            parser = argparse.ArgumentParser()
            parser.add_argument("trial")
            parser.add_argument("recipient")
            args = parser.parse_args()
            server(args.trial, args.recipient)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        raise SystemExit("Essai interrompu. " + str(error)) from None
