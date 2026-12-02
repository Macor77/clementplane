"""Build the standalone, ASCII-only VPS installer from the closed guest bundle."""
import base64
import fcntl
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import stat
import subprocess
import sys
import tempfile


PACKAGE = None
DIGEST = None


def build(site, destination):
    production = Path(__file__).resolve().parent
    service = production.parent
    repo = production.parents[2]
    subprocess.run([repo / "node_modules/.bin/vite", "build", "--config",
                    service / "recette/vite.guest.config.mjs", "--outDir", site],
                   cwd=repo, check=True, env=dict(os.environ, VITE_DOSSIER_ENABLED="false",
                                                  VITE_DOSSIER_API="https://dossiers.clementplane.fr"))
    files = {
        "Caddyfile": (production / "Caddyfile").read_bytes(),
        "installer-https-ferme.sh": (production / "installer-https-ferme.sh").read_bytes(),
        "nginx.conf": subprocess.check_output([sys.executable, service / "recette/rendre_nginx.py", "--production"]),
        "members.conf": (service / "nginx-member-routes.conf").read_bytes(),
    }
    names = {path.relative_to(site).as_posix() for path in site.rglob("*") if path.is_file()}
    if not {"dossier-invite.html", "brand/clementplane-logo-light.svg"} <= names or not any(name.endswith(".js") for name in names):
        sys.exit("Compilation de la page invitee incomplete.")
    for name in sorted(names):
        if name not in ("dossier-invite.html", "brand/clementplane-logo-light.svg") and not re.fullmatch(r"assets/[\w.-]+\.(?:js|css)", name):
            sys.exit("La compilation contient un fichier inattendu.")
        files["site/" + name] = (site / name).read_bytes()
    encoded = {name: base64.b64encode(value).decode("ascii") for name, value in files.items()}
    packet = gzip.compress(json.dumps(encoded, sort_keys=True).encode("ascii"), mtime=0)
    digest = hashlib.sha256(packet).hexdigest()
    source = Path(__file__).read_text("ascii")
    source = source.replace("\nPACKAGE = None\nDIGEST = None\n",
                            f"\nPACKAGE = {base64.b64encode(packet).decode('ascii')!r}\nDIGEST = {digest!r}\n", 1)
    with destination.open("x", encoding="ascii", newline="\n") as out:
        out.write(source)
    print("Kit HTTPS :", digest)


def check_root_directory(path):
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
        sys.exit("Repertoire operateur inattendu : " + str(path))


def install_files(base, files, digest):
    target = base / digest
    if not target.exists():
        with tempfile.TemporaryDirectory(dir=base) as temp:
            stage = Path(temp) / "kit"
            stage.mkdir(mode=0o700)
            for name, data in files.items():
                dest = stage / name
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(data)
                dest.chmod(0o644)
            # Nginx workers traverse the public static tree through a read-only bind mount.
            for path in (stage / "site", stage / "site/assets", stage / "site/brand"):
                path.chmod(0o755)
            stage.rename(target)
    check_root_directory(target)
    paths = list(target.rglob("*"))
    if any(path.is_symlink() for path in paths):
        sys.exit("Lien inattendu dans le kit installe.")
    if {p.relative_to(target).as_posix() for p in paths if p.is_file()} != set(files):
        sys.exit("Inventaire du kit installe inattendu.")
    for name, data in files.items():
        path = target / name
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022 or path.read_bytes() != data:
            sys.exit("Le kit installe a change : " + name)
    return target


def install():
    if os.geteuid() != 0 or socket.gethostname().split(".")[0] != "clementplane-dossiers":
        sys.exit("Transmettre ce fichier au VPS documentaire de Marseille via SSH.")
    os.umask(0o077)
    packet = base64.b64decode(PACKAGE, validate=True)
    if hashlib.sha256(packet).hexdigest() != DIGEST:
        sys.exit("Le fichier transmis est incomplet.")
    files = {k: base64.b64decode(v, validate=True) for k, v in json.loads(gzip.decompress(packet)).items()}
    base = Path("/opt/clementplane-dossier/https-ferme")
    check_root_directory(base.parent)
    base.mkdir(mode=0o700, exist_ok=True)
    check_root_directory(base)
    with open("/run/lock/clementplane-installer-kit-https.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        target = install_files(base, files, DIGEST)
        subprocess.run(["bash", target / "installer-https-ferme.sh", target], check=True)


if __name__ == "__main__":
    try:
        if PACKAGE is None:
            if len(sys.argv) != 2:
                sys.exit("Usage : python3 kit-https.py FICHIER_DE_SORTIE")
            with tempfile.TemporaryDirectory() as temp:
                build(Path(temp) / "site", Path(sys.argv[1]))
        else:
            install()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit("Preparation HTTPS interrompue : " + str(error))
