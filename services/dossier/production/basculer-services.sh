#!/usr/bin/env bash
# Open only at rollout, after the web client and pending recipients have been checked.
# Keep the installed Compose files, images, secrets and scanner volumes.
set -euo pipefail
umask 077
fail() { echo "$*" >&2; exit 1; }
[[ $EUID == 0 && $(hostname -s) == clementplane-dossiers ]] || fail "VPS documentaire requis."
[[ $# == 1 && ( $1 == --activer || $1 == --fermer ) ]] || fail "Choisir --activer ou --fermer."
mode=$1
exec 9>/run/lock/clementplane-preparer-dossier.lock
flock -n 9 || fail "Une autre operation documentaire est en cours."

ref=a6b76603186b17971d25aa1d6fc4f72f986faaa2
project=clementplane-antivirus
release=/opt/clementplane-dossier/releases/$ref
config=/etc/clementplane/dossier-ferme
prod=/etc/clementplane/dossier-production
export DOSSIER_API_ENV_FILE="$prod/portal.env" DOSSIER_WORKER_ENV_FILE="$prod/worker.env"
base=(docker compose --project-directory "$release" -p "$project" -f "$release/compose.yaml"
      -f "$release/compose.gateway.yaml" -f "$config/ferme.yaml" -f "$config/brevo-worker.yaml")
# Retain the identity of each owned container for emergency shutdown.
owned=()
declare -A image_ids
for service in worker api; do
    name="$project-$service-1"
    id=$(docker ps -aq --no-trunc --filter "name=^/$name$")
    if [[ -n $id ]]; then
        identity=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}} {{index .Config.Labels "com.docker.compose.service"}} {{index .Config.Labels "fr.clementplane.preparation"}}' "$id")
        [[ $identity == "$project $service ferme-$ref" ]] || fail "Conteneur inattendu : $name."
        owned+=("$id")
        image_ids[$service]=$(docker inspect -f '{{.Image}}' "$id")
    fi
done

check_files() {
    local dir file
    for dir in "$config" "$prod"; do
        [[ $(realpath -e "$dir") == "$dir" && $(stat -c '%u:%a' "$dir") == 0:700 ]] || return 1
    done
    for file in "$config"/{ferme,brevo-worker}.yaml "$prod"/{portal,worker,brevo-worker}.env; do
        [[ -f $file && ! -L $file && $(stat -c '%u:%a' "$file") == 0:600 ]] || return 1
    done
    [[ -f $release/compose.yaml && -f $release/compose.gateway.yaml ]]
}
if ! check_files; then
    if [[ $mode == --fermer && ${#owned[@]} -gt 0 ]]; then
        docker stop "${owned[@]}" >/dev/null || fail "Arret de secours a verifier."
        fail "Configuration indisponible. Services documentaires arretes."
    fi
    fail "Configuration operateur indisponible."
fi

up=(up -d --no-build --no-deps)
# These two build-only services use images built locally by the preparation script.
check_local_images() {
    local service tagged
    for service in "$@"; do
        tagged=$(docker image inspect -f '{{.Id}}' "$project-$service") || return 1
        if [[ ! $tagged =~ ^sha256:[0-9a-f]{64}$ || $tagged != "${image_ids[$service]:-$tagged}" ]]; then
            echo "Image locale inattendue pour $service." >&2
            return 1
        fi
        image_ids[$service]=$tagged
    done
}
same_image() {
    [[ $(docker inspect -f '{{.Image}}' "$project-$1-1") == "${image_ids[$1]}" ]]
}
probe() {
    local expected=$1 status
    for attempt in {1..15}; do
        status=$(curl -q --silent --noproxy '*' --max-time 2 -o /dev/null -w '%{http_code}' \
            -H 'Content-Type: application/json' --data '{}' http://127.0.0.1:8260/v1/overview) || status=000
        [[ $status == "$expected" ]] && return 0
        [[ $status == 000 ]] || break
        sleep 1
    done
    echo "Portail local : HTTP $status, attendu $expected." >&2
    return 1
}
state_of() {
    "${base[@]}" exec -T "$1" python -c 'import os; print(os.environ["DOSSIER_ENABLED"], os.environ["DOSSIER_MAIL_MODE"])'
}
closed_config() {
    "${base[@]}" config --format json | python3 -c '
import json, sys
services = json.load(sys.stdin)["services"]
api, worker = (services[role]["environment"] for role in ("api", "worker"))
if any((env.get("DOSSIER_ENABLED"), env.get("DOSSIER_MAIL_MODE")) != ("0", "off") for env in (api, worker)):
    sys.exit("Les fichiers de base doivent decrire le mode ferme.")
if (not worker.get("BREVO_API_KEY") or "BREVO_API_KEY" in api
        or not api.get("DOSSIER_FILE_KEYS") or worker.get("DOSSIER_FILE_KEYS")
        or not api.get("DOSSIER_API_GATEWAY_TOKEN") or worker.get("DOSSIER_API_GATEWAY_TOKEN")
        or not worker.get("DOSSIER_WORKER_GATEWAY_TOKEN") or api.get("DOSSIER_WORKER_GATEWAY_TOKEN")
        or not api.get("DOSSIER_HMAC_KEY") or api["DOSSIER_HMAC_KEY"] != worker.get("DOSSIER_HMAC_KEY")):
    sys.exit("Repartition des secrets incorrecte.")'
}
close_services() {
    # Stop background processing and uploads even if subsequent reconfiguration fails.
    "${base[@]}" stop worker api &&
    closed_config && check_local_images worker api &&
    "${base[@]}" "${up[@]}" worker api &&
    same_image worker && same_image api &&
    [[ $(state_of api) == "0 off" && $(state_of worker) == "0 off" ]] &&
    probe 404
}
if [[ $mode == --fermer ]]; then
    if ! close_services; then
        "${base[@]}" stop worker api || { if ((${#owned[@]})); then docker stop "${owned[@]}" >/dev/null || true; fi; }
        fail "Retablissement a verifier. Arret de secours demande."
    fi
    echo "Depot ferme (404), envois desactives."
    exit 0
fi
closed_config
api_state=$(state_of api)
worker_state=$(state_of worker)
[[ "$api_state/$worker_state" == '0 off/0 off' || "$api_state/$worker_state" == '1 off/1 live' ]] || fail "Etat partiel. Utiliser --fermer avant de reprendre."
if [[ $api_state == "0 off" ]]; then probe 404; else probe 401; fi
[[ $("${base[@]}" port api 8000) == 127.0.0.1:8260 ]] || fail "Ecoute de l'API inattendue."
for service in validator clamd signatures; do
    [[ $(docker inspect -f '{{.State.Running}}' "$project-$service-1") == true ]] || fail "Service antivirus indisponible : $service."
done
for service in validator api; do
    [[ $(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/run/dossier"}}{{.Name}}{{end}}{{end}}' "$project-$service-1") == "${project}_sockets" ]] || fail "Volume du validateur inattendu."
done
override=$config/services-ouverts.yaml
override_text='services:
  api:
    environment: {DOSSIER_ENABLED: "1", DOSSIER_MAIL_MODE: "off"}
  worker:
    environment: {DOSSIER_ENABLED: "1", DOSSIER_MAIL_MODE: "live"}'
if [[ -e $override || -L $override ]]; then
    [[ -f $override && ! -L $override && $(stat -c '%u:%a' "$override") == 0:600 ]] &&
        cmp -s "$override" <(echo "$override_text") || fail "Surcharge de mise en service inattendue."
else
    tmp=$(mktemp "$config/.services-ouverts.XXXXXX")
    printf '%s\n' "$override_text" >"$tmp"
    mv -T "$tmp" "$override"
fi
active=("${base[@]}" -f "$override")
# The override changes only the activation flags. Validate its syntax, then check
# connectivity and the scanner in the containers that are already running.
"${active[@]}" config --quiet
check_local_images api worker
for service in api worker; do
    "${base[@]}" exec -T "$service" python -c '
import os, stat, sys
from gateway import rpc
env = os.environ
api = sys.argv[1] == "api"
scope, channel = ("portal", "guest") if api else ("worker", "worker")
if (env.get("DOSSIER_DB_TRANSPORT"),
    env.get("SUPABASE_URL"), env.get("DOSSIER_WEB_ORIGIN"), env.get("DOSSIER_GUEST_ORIGIN")) != (
        "postgrest", "https://hctvkynrgmnxjynbncdi.supabase.co",
        "https://www.clementplane.fr", "https://dossiers.clementplane.fr"):
    sys.exit("Configuration de production inattendue.")
if (not api) != bool(env.get("BREVO_API_KEY")) or (api and not stat.S_ISSOCK(os.stat(env["DOSSIER_SCANNER_SOCKET"]).st_mode)):
    sys.exit("Messagerie ou validateur incorrect.")
if rpc(channel, "health", {}) != {"scope": scope}:
    sys.exit("Passerelle documentaire indisponible.")
' "$service"
done
rollback() {
    local rc=$?
    trap - EXIT INT TERM HUP
    if ((rc != 0)); then
        if close_services; then echo "Activation interrompue, mode ferme retabli." >&2
        else "${base[@]}" stop worker api || true; echo "Verifier le retablissement. Arret de secours demande." >&2; fi
    fi
    exit "$rc"
}
trap rollback EXIT
trap 'exit 1' INT TERM HUP
"${active[@]}" "${up[@]}" api
same_image api && [[ $(state_of api) == '1 off' ]] && probe 401 || fail "Activation du portail interrompue."
check_local_images worker
"${active[@]}" "${up[@]}" worker
same_image worker && [[ $(state_of worker) == '1 live' ]] || fail "Activation du service d'envoi interrompue."
echo "Portail actif, acces anonyme refuse (401). Service d'envoi actif."
