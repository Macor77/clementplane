"""Generate an export-only token locally. Only its SHA-256 digest goes to Supabase."""
import hashlib
import os
import secrets
import sys
import tempfile
from pathlib import Path

path = Path(sys.argv[1])
if not path.exists():
    with tempfile.NamedTemporaryFile(dir=path.parent) as tmp:
        tmp.write(secrets.token_hex(32).encode("ascii") + b"\n")
        tmp.flush()
        os.fsync(tmp.fileno())
        os.link(tmp.name, path)
token = path.read_text().strip()
if path.stat().st_mode & 0o077 or len(token) != 64 or not all(c in "0123456789abcdef" for c in token):
    sys.exit("Vérifier le format et les permissions du fichier de jeton.")
digest = hashlib.sha256(token.encode("ascii")).hexdigest()
print("Empreinte publique du jeton de sauvegarde (SHA-256) :")
print(digest)
