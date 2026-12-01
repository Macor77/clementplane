"""Activate exactly two synthetic Auth identities from a package encrypted to the trial VPS."""
import base64
import json
import os
from pathlib import Path
import re
import socket
import stat
import subprocess
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler, Request

PROJECT = "https://hctvkynrgmnxjynbncdi.supabase.co"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def activate(trial, state, package, public_key, project=PROJECT):
    if (state["trial"] != trial or package["trial"] != trial
            or not time.time() < package["expires"] <= time.time() + 3700):
        raise ValueError("Bloc expire ou destine a un autre essai.")
    client = build_opener(ProxyHandler({}), NoRedirect())

    def request(method, path, body=None, bearer=None):
        headers = {"apikey": public_key, "Content-Type": "application/json"}
        if bearer:
            headers["Authorization"] = "Bearer " + bearer
        data = json.dumps(body).encode() if body is not None else None
        req = Request(project + "/auth/v1/" + path, data=data, method=method, headers=headers)
        try:
            with client.open(req, timeout=20) as res:
                raw = res.read()
                return res.status, json.loads(raw) if raw else {}
        except HTTPError as err:
            with err:
                return err.code, {}

    for role in ("formateur", "of"):
        email = f"recette-dossier-{trial}-{role}@example.invalid"
        current = package[role]
        final = state[role]
        if not all(re.fullmatch(r"[a-zA-Z0-9_!-]{40,80}", p) for p in (current, final)):
            raise ValueError("Parametres du compte fictif incorrects.")

        def login(password):
            status, data = request("POST", "token?grant_type=password", {"email": email, "password": password})
            if status in (400, 401, 422):
                return None
            if (status != 200 or data["user"]["email"].lower() != email
                    or data["user"]["id"] != package["ids"][role]):
                raise ValueError(f"Verification du compte {role} interrompue (HTTP {status}).")
            return data["access_token"]

        # A previous invocation may already have activated this identity.
        session = login(final)
        if not session:
            session = login(current)
            if not session:
                raise ValueError(f"Activation refusee pour le compte {role}.")
            try:
                status, _ = request("PUT", "user", {"password": final, "current_password": current}, session)
                if status != 200:
                    raise ValueError(f"Mise a jour du compte {role} refusee (HTTP {status}).")
            finally:
                request("POST", "logout?scope=local", bearer=session)
            session = login(final)
            if not session:
                raise ValueError(f"Connexion du compte {role} reste a verifier.")
        status, _ = request("POST", "logout?scope=local", bearer=session)
        if status not in (200, 204):
            raise ValueError(f"Fermeture de la session {role} a verifier (HTTP {status}).")


def main():
    trial = sys.argv[1]
    if (not re.fullmatch(r"[a-f0-9]{12}", trial) or os.geteuid() != 0
            or socket.gethostname().split(".")[0] != "clementplane-dossiers"):
        raise ValueError("Essai ou serveur incorrect.")
    directory = Path("/run/clementplane-recette-privee") / trial
    state_file, key = directory / "fictif.json", directory / "liaison.age"
    for path in (directory, state_file, key):
        perms = path.lstat()
        if perms.st_uid != 0 or stat.S_IMODE(perms.st_mode) & 0o077 or path.is_symlink():
            raise ValueError("Permissions privees requises.")
    encrypted = base64.b64decode(sys.argv[2], validate=True)
    data = subprocess.run(["age", "-d", "-i", str(key)], input=encrypted,
                          capture_output=True, check=True, timeout=15).stdout
    public_key = Path("/etc/clementplane/dossier-backup/apikey").read_text().strip()
    if not re.fullmatch(r"sb_publishable_[a-zA-Z0-9_-]+", public_key):
        raise ValueError("Cle publique du projet indisponible.")
    activate(trial, json.loads(state_file.read_bytes()), json.loads(data), public_key)
    key.unlink()  # The original trial removes its empty private directory at completion.
    print("Deux connexions de test verifiees. Appuie sur Entree dans la premiere fenetre.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, IndexError, URLError, subprocess.SubprocessError) as error:
        raise SystemExit("Activation interrompue : " + str(error)) from None
