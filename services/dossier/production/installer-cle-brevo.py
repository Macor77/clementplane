"""Install the private Brevo credential for the production mail worker."""
import getpass
import os
from pathlib import Path
import re
import socket
import stat
import sys
import tempfile
import warnings


DIRECTORY = Path("/etc/clementplane/dossier-production")
KEY = re.compile(rb"xkeysib-[A-Za-z0-9._-]{16,512}")
PROJECT_LINE = b"SUPABASE_URL=https://hctvkynrgmnxjynbncdi.supabase.co"


def private_bytes(path):
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    with os.fdopen(os.open(path, flags), "rb") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o600 or info.st_size > 8192:
            raise ValueError("Fichier operateur prive attendu.")
        return stream.read(8193)


def check_existing(path):
    content = private_bytes(path)
    if not re.fullmatch(rb"BREVO_API_KEY=" + KEY.pattern + rb"\n", content):
        raise ValueError("Le fichier Brevo existant requiert une verification operateur.")


def install(directory):
    info = directory.lstat()
    if (directory.resolve(strict=True) != directory or not stat.S_ISDIR(info.st_mode)
            or info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o700):
        raise ValueError("Repertoire de production incorrect.")
    settings = private_bytes(directory / "worker.env").splitlines()
    if not {PROJECT_LINE, b"DOSSIER_ENABLED=0", b"DOSSIER_MAIL_MODE=off"}.issubset(settings):
        raise ValueError("Le worker du projet doit etre en mode ferme.")
    path = directory / "brevo-worker.env"
    try:
        check_existing(path)
    except FileNotFoundError:
        pass
    else:
        print("Une cle API Brevo est deja enregistree pour le worker.")
        return

    if not sys.stdin.isatty():
        raise ValueError("Un terminal SSH interactif (-t) est requis.")
    # Refuse the fallback that would echo the key if terminal control failed.
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        key = getpass.getpass("Cle API Brevo dediee au dossier (saisie masquee) : ").encode("ascii")
    if not KEY.fullmatch(key):
        raise ValueError("Format de cle API Brevo inattendu.")
    with tempfile.NamedTemporaryFile(dir=directory) as temp:
        temp.write(b"BREVO_API_KEY=" + key + b"\n")
        temp.flush()
        os.fsync(temp.fileno())
        try:
            os.link(temp.name, path)
        except FileExistsError:
            check_existing(path)
            print("Une cle API Brevo est deja enregistree pour le worker.")
            return
    print("Cle API Brevo enregistree pour le worker. Prise en compte au prochain raccordement ferme.")


if __name__ == "__main__":
    if len(sys.argv) != 1 or os.geteuid() != 0 or socket.gethostname().split(".")[0] != "clementplane-dossiers":
        sys.exit("Lancer ce programme sans argument sur le VPS documentaire de Marseille.")
    os.umask(0o077)
    try:
        install(DIRECTORY)
    except (OSError, EOFError, UnicodeError, getpass.GetPassWarning, KeyboardInterrupt):
        sys.exit("Saisie ou installation interrompue.")
    except ValueError as error:
        sys.exit(str(error))
