#!/usr/bin/env bash
# Préparer ou raccorder les deux services sans ouvrir le dépôt ni la messagerie.
set -euo pipefail
umask 077

ref=a6b76603186b17971d25aa1d6fc4f72f986faaa2
archive_sha=4d399dea52518ad3a0c9de7d1dd85e9f3f67596fb33240fdf9b0021f87779ba4
project=clementplane-antivirus
root=/opt/clementplane-dossier
release="$root/releases/$ref"
conf=/etc/clementplane/dossier-ferme
prod=/etc/clementplane/dossier-production

fail() { echo "$*" >&2; exit 1; }
[[ $EUID == 0 && $(hostname -s) == clementplane-dossiers ]] || fail "Commande réservée au VPS documentaire de Marseille."
(( $# == 0 )) || [[ $# == 1 && $1 == --raccorder-production ]] || fail "Option inconnue."
raccorder=${1:-}
if [[ -z $raccorder && -e $prod ]]; then
    fail "La configuration de production existe. Utiliser --raccorder-production pour la vérifier en mode fermé."
fi
exec 9>/run/lock/clementplane-preparer-dossier.lock
flock -n 9 || fail "Une installation est déjà en cours."
docker compose version >/dev/null
container() {
    docker ps -aq --filter "label=com.docker.compose.project=$project" --filter "label=com.docker.compose.service=$1"
}
for service in signatures clamd validator; do
    id=$(container "$service")
    [[ -n $id && $(docker inspect --format '{{.State.Running}}' "$id") == true ]] || fail "Service attendu indisponible : $service."
done
socket_volume=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/run/dossier"}}{{.Name}}{{end}}{{end}}' "$(container validator)")
[[ $socket_volume == "${project}_sockets" ]] || fail "Le validateur utilise un autre volume de sockets."
for service in api worker; do
    id=$(container "$service")
    if [[ -n $id ]]; then
        marker=$(docker inspect --format '{{index .Config.Labels "fr.clementplane.preparation"}}' "$id")
        [[ $marker == "ferme-$ref" ]] || fail "Un autre service $service existe. Installation interrompue."
    fi
done
if [[ -z $(container api) && -n $(ss -H -ltn 'sport = :8260') ]]; then
    fail "Le port local 8260 est déjà occupé."
fi

install -d -m 0700 "$root/releases" "$conf"
temp=$(mktemp -d "$root/releases/.preparation.XXXXXXXX")
trap 'rm -rf -- "$temp"' EXIT
if [[ ! -d $release ]]; then
    curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
        "https://codeload.github.com/Macor77/clementplane/tar.gz/$ref" -o "$temp/source.tgz"
    echo "$archive_sha  $temp/source.tgz" | sha256sum --check --status || fail "Empreinte de la source incorrecte."
    tar -xzf "$temp/source.tgz" -C "$temp" "clementplane-$ref/services/dossier"
    mv -T "$temp/clementplane-$ref/services/dossier" "$release"
fi
cat >"$temp/ferme.env" <<'ENV'
DOSSIER_ENABLED=0
DOSSIER_MAIL_MODE=off
DOSSIER_WEB_ORIGIN=https://www.clementplane.fr
DOSSIER_GUEST_ORIGIN=https://dossiers.clementplane.fr
ENV
cat >"$temp/ferme.yaml" <<YAML
services:
  api:
    labels: {fr.clementplane.preparation: "ferme-$ref"}
  worker:
    labels: {fr.clementplane.preparation: "ferme-$ref"}
YAML
for file in ferme.env ferme.yaml; do
    if [[ -e "$conf/$file" ]]; then
        cmp -s "$temp/$file" "$conf/$file" || fail "Le fichier existant $file a été modifié. Installation interrompue."
    else
        install -m 0600 "$temp/$file" "$conf/$file"
    fi
done
export DOSSIER_API_ENV_FILE="$conf/ferme.env" DOSSIER_WORKER_ENV_FILE="$conf/ferme.env"
compose=(docker compose --project-directory "$release" -p "$project" -f "$release/compose.yaml" -f "$release/compose.gateway.yaml" -f "$conf/ferme.yaml")
with_brevo=0
if [[ -n $raccorder ]]; then
    [[ -d $prod && ! -L $prod && $(stat -c '%u:%a' "$prod") == 0:700 ]] || fail "Répertoire de configuration indisponible."
    for role in portal worker; do
        path="$prod/$role.env"
        [[ -f $path && ! -L $path && $(stat -c '%u:%a' "$path") == 0:600 ]] || fail "Fichier de configuration indisponible pour $role."
    done
    export DOSSIER_API_ENV_FILE="$prod/portal.env" DOSSIER_WORKER_ENV_FILE="$prod/worker.env"
    brevo="$prod/brevo-worker.env"
    if [[ -e $brevo || -L $brevo ]]; then
        [[ -f $brevo && ! -L $brevo && $(stat -c '%u:%a' "$brevo") == 0:600 ]] || fail "Fichier de messagerie privé attendu."
        python3 - "$brevo" <<'PY'
import re, sys
with open(sys.argv[1], "rb") as file:
    if not re.fullmatch(rb"BREVO_API_KEY=xkeysib-[A-Za-z0-9._-]{16,512}\n", file.read(1024)):
        sys.exit("Le fichier de messagerie doit contenir uniquement la clé API Brevo.")
PY
        cat >"$temp/brevo-worker.yaml" <<YAML
services:
  worker:
    env_file:
      - "$brevo"
YAML
        if [[ -e $conf/brevo-worker.yaml ]]; then
            cmp -s "$temp/brevo-worker.yaml" "$conf/brevo-worker.yaml" || fail "Configuration additionnelle du worker inattendue."
        else
            install -m 0600 "$temp/brevo-worker.yaml" "$conf/brevo-worker.yaml"
        fi
        compose+=(-f "$conf/brevo-worker.yaml")
        with_brevo=1
    fi
    # Inspect the resolved configuration in memory before starting either process.
    "${compose[@]}" config --format json | python3 -c '
import json, sys
services = json.load(sys.stdin)["services"]
api, worker = (services[name]["environment"] for name in ("api", "worker"))
for env in (api, worker):
    if (env.get("DOSSIER_ENABLED"), env.get("DOSSIER_MAIL_MODE"), env.get("DOSSIER_DB_TRANSPORT"),
            env.get("SUPABASE_URL")) != ("0", "off", "postgrest", "https://hctvkynrgmnxjynbncdi.supabase.co"):
        sys.exit("Configuration fermée attendue.")
if ("BREVO_API_KEY" in api or bool(worker.get("BREVO_API_KEY")) != (sys.argv[1] == "1")
        or not api.get("DOSSIER_API_GATEWAY_TOKEN") or not worker.get("DOSSIER_WORKER_GATEWAY_TOKEN")
        or api.get("DOSSIER_WORKER_GATEWAY_TOKEN") or worker.get("DOSSIER_API_GATEWAY_TOKEN")
        or worker.get("DOSSIER_FILE_KEYS") or not api.get("DOSSIER_FILE_KEYS")
        or not api.get("DOSSIER_HMAC_KEY") or api["DOSSIER_HMAC_KEY"] != worker.get("DOSSIER_HMAC_KEY")):
    sys.exit("Répartition des clés entre services incorrecte.")
' "$with_brevo"
else
    "${compose[@]}" config --quiet
    "${compose[@]}" build api worker
fi
"${compose[@]}" up -d --no-build --no-deps api worker
[[ $("${compose[@]}" port api 8000) == 127.0.0.1:8260 ]] || fail "Écoute de l'API inattendue."
for service in api worker; do
    expected=0
    if [[ $service == worker ]]; then expected=$with_brevo; fi
    "${compose[@]}" exec -T "$service" python -c '
import os, sys
env = os.environ
if (env.get("DOSSIER_ENABLED"), env.get("DOSSIER_MAIL_MODE"), env.get("DOSSIER_DB_TRANSPORT")) != ("0", "off", "postgrest"):
    sys.exit("Service documentaire en mode fermé attendu.")
available = bool(env.get("BREVO_API_KEY")) if sys.argv[1] == "1" else "BREVO_API_KEY" not in env
if not available:
    sys.exit("Répartition de la clé de messagerie à vérifier.")
' "$expected"
done
"${compose[@]}" exec -T api python -c 'import os, stat; assert stat.S_ISSOCK(os.stat(os.environ["DOSSIER_SCANNER_SOCKET"]).st_mode)'
for attempt in {1..20}; do
    status=$(curl --silent --max-time 3 --noproxy '*' -o /dev/null -w '%{http_code}' \
        -H 'Content-Type: application/json' --data '{}' http://127.0.0.1:8260/v1/upload) || status=000
    [[ $status == 404 ]] && break
    [[ $status == 000 ]] || fail "Réponse inattendue du portail fermé : HTTP $status."
    sleep 1
done
[[ $status == 404 ]] || fail "Le portail local ne répond pas."
if [[ -n $raccorder ]]; then
    "${compose[@]}" exec -T worker python -c 'from gateway import rpc; assert rpc("worker", "health", {}) == {"scope": "worker"}' || fail "Supabase ne confirme pas le service d’envoi."
    "${compose[@]}" exec -T api python - <<'PY'
from uuid import uuid4

from gateway import rpc
from owner import scan_file
from protection import seal, unseal

if rpc("guest", "health", {}) != {"scope": "portal"}:
    raise SystemExit("Supabase ne confirme pas le portail.")
png = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8//8/AwMDEwMDAwMDAwAkBgMB/DXemwAAAABJRU5ErkJggg=="
mime, clean = scan_file({"file": png})
doc, version = uuid4(), uuid4()
kid, encrypted = seal(doc, version, mime, clean)
if (mime != "image/png" or kid != "prod-2026-12-02-7aa4d21e"
        or unseal(kid, doc, version, mime, encrypted) != clean):
    raise SystemExit("Contrôle de la pièce témoin interrompu.")
PY
    echo "Portail et worker connectés à Supabase. Témoin analysé, chiffré et relu. Dépôt fermé (404), envois désactivés."
    if [[ $with_brevo == 1 ]]; then echo "Clé Brevo chargée par le service d’envoi, envois désactivés."; fi
    exit 0
fi
echo "API locale prête (dépôt fermé, HTTP 404). Worker démarré, envois désactivés. Socket du validateur présent."
