"""Enroll the private Marseille trial. Only SHA-256 fingerprints leave the terminal."""
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import socket
import stat
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler, Request

PROJECT = "https://hctvkynrgmnxjynbncdi.supabase.co"
DIRECTORY = Path("/etc/clementplane/dossier-prive")
PUBLIC_KEY = Path("/etc/clementplane/dossier-backup/apikey")
SCOPES = {
    "portal": ("DOSSIER_API_GATEWAY_TOKEN", "guest"),
    "worker": ("DOSSIER_WORKER_GATEWAY_TOKEN", "worker"),
}


class DirectOnly(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def service_token(directory, scope):
    variable = SCOPES[scope][0]
    path = directory / (scope + ".env")
    if not path.exists():
        with tempfile.NamedTemporaryFile(dir=directory) as tmp:
            value = secrets.token_hex(32)
            tmp.write((variable + "=" + value + "\n").encode("ascii"))
            tmp.flush()
            os.fsync(tmp.fileno())
            try:
                os.link(tmp.name, path)
            except FileExistsError:
                pass
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), "r", encoding="ascii") as f:
        meta = os.fstat(f.fileno())
        if not stat.S_ISREG(meta.st_mode) or meta.st_uid != os.geteuid() or stat.S_IMODE(meta.st_mode) != 0o600:
            raise ValueError("Permissions incorrectes pour " + scope)
        row = f.read(256)
        match = re.fullmatch(variable + r"=([0-9a-f]{64})\n", row)
        if not match:
            raise ValueError("Fichier de jeton invalide pour " + scope)
        return match.group(1)


def health(client, api_key, token, channel, scope):
    req = Request(PROJECT + "/rest/v1/rpc/clementplane_dossier_" + channel,
                  data=b'{"operation":"health","payload":{}}',
                  headers={"Content-Type": "application/json", "apikey": api_key,
                           "x-dossier-gateway": token})
    try:
        with client.open(req, timeout=12) as result:
            if result.status == 200 and json.load(result) == {"scope": scope}:
                return True
            raise ValueError("Reponse inattendue pour " + scope)
    except HTTPError as err:
        with err:
            if err.code in (401, 403) and json.loads(err.read(4096)).get("code") == "42501":
                return False
            raise ValueError("Supabase a renvoye HTTP " + str(err.code)) from None


def main():
    if os.geteuid() != 0 or socket.gethostname().split(".")[0] != "clementplane-dossiers":
        raise ValueError("Lancer la commande sur le VPS clementplane-dossiers avec le compte root.")
    os.umask(0o077)
    api_key = PUBLIC_KEY.read_text(encoding="ascii").strip()
    if not re.fullmatch(r"sb_publishable_[a-zA-Z0-9_-]+", api_key):
        raise ValueError("La cle publique configuree pour la sauvegarde est indisponible.")
    DIRECTORY.mkdir(mode=0o700, parents=True, exist_ok=True)
    metadata = DIRECTORY.lstat()
    if not stat.S_ISDIR(metadata.st_mode) or stat.S_IMODE(metadata.st_mode) != 0o700 or metadata.st_uid != 0:
        raise ValueError("Verifier le repertoire prive des jetons.")
    tokens = {scope: service_token(DIRECTORY, scope) for scope in SCOPES}
    if tokens["portal"] == tokens["worker"]:
        raise ValueError("Deux jetons distincts sont requis.")
    print("Copie ces deux empreintes publiques dans la conversation :", flush=True)
    for scope, token in tokens.items():
        print(scope, hashlib.sha256(token.encode("ascii")).hexdigest(), flush=True)
    print("Garde cette fenetre ouverte. Le controle reprend automatiquement apres enregistrement.", flush=True)
    client = build_opener(ProxyHandler({}), DirectOnly())
    deadline = time.monotonic() + 20 * 60
    while time.monotonic() < deadline:
        try:
            active = [health(client, api_key, tokens[s], channel, s) for s, (_, channel) in SCOPES.items()]
            if all(active):
                if (health(client, api_key, tokens["worker"], "guest", "portal")
                        or health(client, api_key, tokens["portal"], "worker", "worker")):
                    raise ValueError("Isolation des deux autorisations incorrecte.")
                print("Raccordement prive verifie : portail OK, worker OK, jetons intervertis refuses.", flush=True)
                return
        except (URLError, TimeoutError):
            pass
        time.sleep(15)
    raise ValueError("Controle en attente. Relance la meme commande pour reutiliser les deux jetons.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as err:
        raise SystemExit("Controle interrompu. " + str(err)) from None
