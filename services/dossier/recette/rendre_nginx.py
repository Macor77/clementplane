"""Render the shared dossier access policy for direct TLS or behind Caddy."""
import argparse
import os
from pathlib import Path
import re
import sys


TEMPLATE = Path(__file__).with_name("nginx-guest.conf.template")


def render(settings, listener):
    values = dict(settings, LISTENER=listener)
    return re.sub(r"\$\{DOSSIER_([A-Z_]+)\}", lambda m: values[m[1]], TEMPLATE.read_text())


def render_tls(settings):
    lines = [f"listen {settings['HTTPS_LISTEN']} ssl;"]
    if settings.get("HTTPS_EXTRA_LISTEN"):
        lines.append(settings["HTTPS_EXTRA_LISTEN"])
    lines.extend([
        f"ssl_certificate {settings['TLS_CERT']};",
        f"ssl_certificate_key {settings['TLS_KEY']};",
        "ssl_protocols TLSv1.2 TLSv1.3;",
    ])
    return render(settings, "\n    ".join(lines))


def render_production():
    # Caddy overwrites this header from its TCP peer before reaching this loopback listener.
    listener = "\n    ".join(["listen 127.0.0.1:18261;", "set_real_ip_from 127.0.0.1;", "real_ip_header X-Real-IP;"])
    return render({"API_PORT": "8260", "GUEST_HOST": "dossiers.clementplane.fr", "GUEST_ROOT": "/srv/guest"}, listener)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--production", action="store_true", help="use the loopback listener behind Caddy")
    if parser.parse_args().production:
        sys.stdout.write(render_production())
    else:
        names = ("HTTPS_LISTEN", "TLS_CERT", "TLS_KEY", "API_PORT", "GUEST_HOST", "GUEST_ROOT")
        try:
            settings = {name: os.environ["DOSSIER_" + name] for name in names}
        except KeyError as error:
            parser.error(f"Missing environment variable {error.args[0]}")
        settings["HTTPS_EXTRA_LISTEN"] = os.environ.get("DOSSIER_HTTPS_EXTRA_LISTEN", "")
        sys.stdout.write(render_tls(settings))
