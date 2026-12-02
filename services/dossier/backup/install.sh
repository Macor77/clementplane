#!/bin/bash
# Prepare the dedicated backup on the Clementplane VPS. Start only after a successful export.
set -euo pipefail
umask 077
here=$(cd -- "$(dirname -- "$0")" && pwd)
if [[ $# != 2 || $(id -u) != 0 || $(hostname -s) != clementplane-dossiers ]]; then
    echo "Usage sur le VPS clementplane-dossiers, en root : bash install.sh CLE_PUBLIQUE FICHIER_API_PUBLIABLE" >&2
    exit 1
fi
recipient=$(realpath -- "$1")
# Key delivery must not replace the only recovery key for existing archives.
conf=/etc/clementplane/dossier-backup
bin=/opt/clementplane-dossier-backup
if [[ -f "$conf/recipient.pub" ]] && ! cmp -s "$recipient" "$conf/recipient.pub"; then
    echo "Clé publique différente de celle déjà installée. Préserver les clés des anciennes archives." >&2
    exit 1
fi
if ! grep -Eq '^sb_publishable_[a-zA-Z0-9_-]+$' "$2"; then
    echo "La clé API publiable du projet est attendue." >&2
    exit 1
fi
if ! command -v age >/dev/null; then apt-get install -y --no-install-recommends age; fi
# Only a public recipient file suitable for age may be installed.
if ! awk 'NF { n++; if ($1 != "ssh-ed25519") bad=1 } END { exit (n != 1 || bad) }' "$recipient"; then
    echo "Une seule clé publique SSH Ed25519 est attendue." >&2
    exit 1
fi
age -R "$recipient" </dev/null >/dev/null
install -d -m 0755 "$conf" "$bin"
install -m 0644 "$here/archive.py" "$here/source.py" "$bin/"
install -m 0644 "$2" "$conf/apikey"
install -m 0644 "$recipient" "$conf/recipient.pub"
install -m 0644 "$here"/clementplane-dossier-backup.{service,timer} /etc/systemd/system/
systemctl daemon-reload

/usr/bin/python3 "$here/prepare_token.py" "$conf/token"
echo "Transmettre cette empreinte à l’opérateur Supabase pour associer le VPS à l’export."
echo "Une fois l’empreinte enregistrée, lancer : systemctl start clementplane-dossier-backup.service && systemctl enable --now clementplane-dossier-backup.timer"
if [[ -t 0 ]]; then
    read -r -p "Après confirmation de l’enregistrement de cette empreinte, appuyer sur Entrée pour le premier export : " _
    systemctl start clementplane-dossier-backup.service
    systemctl enable --now clementplane-dossier-backup.timer
    systemctl list-timers clementplane-dossier-backup.timer
fi
