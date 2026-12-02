#!/usr/bin/env bash
# Switch the static guest site on the existing local Nginx port. Caddy stays up.
set -euo pipefail
umask 077
die() { echo "$*" >&2; exit 1; }
[[ $EUID == 0 && $(hostname -s) == clementplane-dossiers ]] || die "VPS documentaire requis."
[[ $# == 2 && $1 =~ ^/opt/clementplane-dossier/page-invite/([0-9a-f]{64})$ ]] || die "Kit de bascule inattendu."
revision=${BASH_REMATCH[1]}
kit=$1
[[ $(realpath -e "$kit") == "$kit" ]] || die "Chemin du kit inattendu."
[[ $2 == --activer-page || $2 == --restaurer-page ]] || die "Mode de bascule inattendu."
exec 9>/run/lock/clementplane-preparer-dossier.lock
flock -n 9 || die "Une autre operation documentaire est en cours."

closed=clementplane-dossier-web
active=clementplane-dossier-web-actif
label=fr.clementplane.https-ferme
original=$(docker inspect -f "{{index .Config.Labels \"$label\"}}" "$closed")
[[ $original =~ ^[0-9a-f]{64}$ ]] || die "Conteneur web d'origine inconnu."
[[ $(docker inspect -f "{{index .Config.Labels \"$label\"}}" clementplane-dossier-tls) == "$original" ]] || die "Terminaison TLS distincte."
origin="/opt/clementplane-dossier/https-ferme/$original"
source_site=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/srv/guest"}}{{.Source}}{{end}}{{end}}' "$closed")
[[ $source_site == "$origin/site" && $(realpath -e "$origin") == "$origin" ]] || die "Site d'origine inattendu."

running() { [[ $(docker inspect -f '{{.State.Running}}' "$1") == true ]]; }
active_id=$(docker ps -aq --no-trunc --filter "name=^/${active}$")
if [[ -n $active_id ]]; then
    [[ $(docker inspect -f '{{index .Config.Labels "fr.clementplane.page-invite"}}' "$active_id") == "$revision" ]] || die "Restaurer la page avec le kit actif avant de changer de revision."
    [[ $(docker inspect -f "{{index .Config.Labels \"$label\"}}" "$active_id") == "$original" ]] || die "La page active depend d'un autre kit HTTPS."
fi
if [[ $2 == --activer-page && -z $active_id ]]; then
    image=$(docker inspect -f '{{.Image}}' "$closed")
    [[ $image =~ ^sha256:[0-9a-f]{64}$ ]] || die "Image Nginx invalide."
    opts=(--read-only --security-opt no-new-privileges --memory 128m --ulimit core=0
          --tmpfs /var/cache/nginx --tmpfs /var/run:mode=755
          --mount "type=bind,src=$origin/nginx.conf,dst=/etc/nginx/conf.d/default.conf,readonly"
          --mount "type=bind,src=$origin/members.conf,dst=/etc/nginx/dossier-enabled/members.conf,readonly"
          --mount "type=bind,src=$kit/site,dst=/srv/guest,readonly" --entrypoint nginx)
    docker run --rm --network none "${opts[@]}" "$image" -t
    active_id=$(docker create --network host --restart unless-stopped --name "$active" \
        --label "fr.clementplane.page-invite=$revision" --label "$label=$original" "${opts[@]}" "$image" -g 'daemon off;')
fi
if [[ $2 == --activer-page ]]; then
    previous=$closed; target=$active_id; site=$kit/site
else
    previous=$active_id; target=$closed; site=$origin/site
fi
temp=$(mktemp -d)
previous_running=no
started=no
cleanup() {
    local rc=$?
    trap - EXIT INT TERM HUP
    if (( rc != 0 )); then
        if [[ $started == yes ]]; then docker stop "$target" >/dev/null || echo "Verifier le conteneur web cible." >&2; fi
        if [[ $previous_running == yes ]]; then docker start "$previous" >/dev/null || echo "Retablir le conteneur web precedent." >&2; fi
    fi
    rm -rf -- "$temp"
    exit "$rc"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
if [[ -n $previous ]] && running "$previous"; then
    previous_running=yes
    docker stop "$previous" >/dev/null
fi
if ! running "$target"; then
    started=yes
    docker start "$target" >/dev/null
fi
host=dossiers.clementplane.fr
for path in "$site"/dossier-invite.html "$site"/assets/* "$site"/brand/*; do
    filename=${path#"$site"/}
    curl -q --fail --silent --show-error --noproxy '*' --resolve "$host:443:127.0.0.1" \
        --retry 5 --retry-connrefused --retry-max-time 15 --max-time 5 \
        "https://$host/$filename" -o "$temp/fichier"
    cmp -s "$path" "$temp/fichier" || die "Le contenu HTTPS differe pour $filename."
done
if [[ $2 == --restaurer-page && -n $active_id ]]; then
    docker rm "$active_id" >/dev/null
fi
echo "Page invitee verifiee en HTTPS ($2)."
