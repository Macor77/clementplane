#!/usr/bin/env bash
# Installer l'API sur la boucle locale et le worker en sommeil, avant la remise des clés.
set -euo pipefail
umask 077

ref=a6b76603186b17971d25aa1d6fc4f72f986faaa2
archive_sha=4d399dea52518ad3a0c9de7d1dd85e9f3f67596fb33240fdf9b0021f87779ba4
project=clementplane-antivirus
root=/opt/clementplane-dossier
release="$root/releases/$ref"
conf=/etc/clementplane/dossier-ferme

fail() { echo "$*" >&2; exit 1; }
[[ $EUID == 0 && $(hostname -s) == clementplane-dossiers ]] || fail "Commande réservée au VPS documentaire de Marseille."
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
"${compose[@]}" config --quiet
"${compose[@]}" build api worker
"${compose[@]}" up -d --no-build --no-deps api worker
[[ $("${compose[@]}" port api 8000) == 127.0.0.1:8260 ]] || fail "Écoute de l'API inattendue."
for service in api worker; do
    "${compose[@]}" exec -T "$service" python -c 'import os; assert os.environ["DOSSIER_ENABLED"] == "0" and os.environ["DOSSIER_MAIL_MODE"] == "off" and os.environ["DOSSIER_DB_TRANSPORT"] == "postgrest"'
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
echo "API locale prête (dépôt fermé, HTTP 404). Worker démarré, envois désactivés. Socket du validateur présent."
