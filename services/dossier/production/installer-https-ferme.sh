#!/usr/bin/env bash
# Raccorder le domaine au portail fermé. Le kit a été vérifié avant l'appel.
set -euo pipefail
umask 077

die() { echo "$*" >&2; exit 1; }
[[ $EUID == 0 && $(hostname -s) == clementplane-dossiers ]] || die "Le VPS documentaire de Marseille est requis."
[[ $# == 1 && $1 =~ ^/opt/clementplane-dossier/https-ferme/[a-f0-9]{64}$ ]] || die "Répertoire du kit inattendu."
kit=$1
[[ $(realpath -e "$kit") == "$kit" ]] || die "Le kit HTTPS est indisponible."
for file in Caddyfile nginx.conf members.conf site/dossier-invite.html; do
    [[ -s $kit/$file && ! -L $kit/$file ]] || die "Fichier du kit manquant : $file."
done
[[ ! -e $kit/site/index.html ]] || die "Une compilation dédiée aux invités est requise."
domain=dossiers.clementplane.fr
store=/opt/clementplane-recette/certificat-dossiers
[[ $(realpath -m "$store") == "$store" ]] || die "Chemin inattendu pour le stockage du certificat."
if [[ -e $store ]]; then
    [[ -d $store && $(stat -c '%u:%a' "$store") == 0:700 ]] || die "Vérifier les permissions du stockage du certificat."
else
    install -d -m 0700 "$store"
fi
exec 9>/run/lock/clementplane-preparer-dossier.lock
flock -n 9 || die "Une autre opération documentaire est en cours."

curl_opts=(-q --silent --show-error --noproxy '*' --connect-timeout 2 --max-time 6)
closed_portal() {
    local service id status
    for service in api worker; do
        id=$(docker ps --no-trunc -q --filter label=com.docker.compose.project=clementplane-antivirus \
                                   --filter "label=com.docker.compose.service=$service")
        [[ $id =~ ^[0-9a-f]{64}$ ]] || die "Service indisponible : $service."
        docker exec "$id" python -c "import os,sys; sys.exit((os.getenv('DOSSIER_ENABLED'),os.getenv('DOSSIER_MAIL_MODE')) != ('0','off'))" \
            || die "Le portail et les envois doivent être fermés."
        if [[ $service == api ]]; then
            [[ $(docker port "$id" 8000/tcp) == 127.0.0.1:8260 ]] || die "Adresse du portail inattendue."
        fi
    done
    status=$(curl "${curl_opts[@]}" -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' --data '{}' \
        http://127.0.0.1:8260/v1/upload)
    [[ $status == 404 ]] || die "Le dépôt du portail doit répondre 404."
}
closed_portal

label=fr.clementplane.https-ferme
declare -A names=([web]=clementplane-dossier-web [tls]=clementplane-dossier-tls)
declare -A images=([web]=nginx:stable-alpine [tls]=caddy:2-alpine)
declare -A ids
for role in web tls; do
    name=${names[$role]}
    id=$(docker ps -aq --no-trunc --filter "name=^/${name}$")
    if [[ -n $id ]]; then
        [[ $(docker inspect -f "{{index .Config.Labels \"$label\"}}" "$id") == "${kit##*/}" ]] \
            || die "Le nom $name est déjà utilisé par une autre installation."
        images[$role]=$(docker inspect -f '{{.Image}}' "$id")
    else
        if ! docker image inspect "${images[$role]}" >/dev/null 2>&1; then
            docker pull "${images[$role]}"
        fi
        images[$role]=$(docker image inspect -f '{{.Id}}' "${images[$role]}")
    fi
    [[ ${images[$role]} =~ ^sha256:[0-9a-f]{64}$ ]] || die "Image indisponible pour $name."
    ids[$role]=$id
done

# With host networking, verify that every listening PID belongs to the expected container.
listeners() {
    local port=$1 id=$2 required=$3 listening tasks
    listening=$(ss -H -ltnp "sport = :$port")
    if [[ -z $listening ]]; then
        [[ $required == no ]] || die "Le port $port ne répond pas."
        return
    fi
    [[ -n $id && $(docker inspect -f '{{.State.Running}}' "$id") == true ]] || die "Le port $port est déjà utilisé."
    tasks=$(docker top "$id" -eo pid)
    LISTENERS="$listening" TASKS="$tasks" python3 - "$port" <<'PY'
import os, re, sys
pids = set(os.environ["TASKS"].split())
for line in os.environ["LISTENERS"].splitlines():
    owners = set(re.findall(r"pid=(\d+)", line))
    if not owners or not owners.issubset(pids):
        sys.exit("Un autre processus utilise le port " + sys.argv[1] + ".")
    if sys.argv[1] == "18261" and line.split()[3] != "127.0.0.1:18261":
        sys.exit("Nginx doit écouter uniquement sur la boucle locale.")
PY
}
listeners 18261 "${ids[web]}" no
listeners 443 "${ids[tls]}" no

common=(--read-only --security-opt no-new-privileges --memory 128m --ulimit core=0)
web=(--tmpfs /var/cache/nginx --tmpfs /var/run:mode=755
    --mount "type=bind,src=$kit/nginx.conf,dst=/etc/nginx/conf.d/default.conf,readonly"
    --mount "type=bind,src=$kit/members.conf,dst=/etc/nginx/dossier-enabled/members.conf,readonly"
    --mount "type=bind,src=$kit/site,dst=/srv/guest,readonly" --entrypoint nginx)
tls=(--tmpfs /config --tmpfs /tmp --mount "type=bind,src=$kit/Caddyfile,dst=/etc/caddy/Caddyfile,readonly"
    --entrypoint caddy)
caddy_config=(--config /etc/caddy/Caddyfile --adapter caddyfile)
docker run --rm --network none "${common[@]}" "${web[@]}" "${images[web]}" -t
docker run --rm --network none "${common[@]}" "${tls[@]}" --tmpfs /data "${images[tls]}" validate "${caddy_config[@]}"

created=()
restarted=()
temp=$(mktemp -d)
cleanup() {
    local code=$? id
    trap - EXIT HUP INT TERM
    if ((code != 0)); then
        for id in "${created[@]}"; do docker rm -f "$id" >/dev/null || echo "Vérifier le conteneur $id." >&2; done
        for id in "${restarted[@]}"; do docker stop "$id" >/dev/null || echo "Vérifier le conteneur $id." >&2; done
    fi
    rm -rf -- "$temp"
    exit "$code"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
start() {
    local role=$1 id=${ids[$1]}
    shift
    if [[ -z $id ]]; then
        id=$(docker create --name "${names[$role]}" --network host --restart unless-stopped \
             --label "$label=${kit##*/}" "${common[@]}" "$@")
        created=("$id" "${created[@]}")
        ids[$role]=$id
    elif [[ $(docker inspect -f '{{.State.Running}}' "$id") == true ]]; then
        return
    else
        restarted=("$id" "${restarted[@]}")
    fi
    docker start "$id" >/dev/null
}
start web "${web[@]}" "${images[web]}" -g 'daemon off;'
start tls "${tls[@]}" --mount "type=bind,src=$store,dst=/data" "${images[tls]}" run "${caddy_config[@]}"
https="https://$domain"
resolve=(--resolve "$domain:443:127.0.0.1")
# Allow time for ACME if renewal is needed. Curl checks the hostname and system CA.
ready=no
deadline=$((SECONDS+180))
while ((SECONDS < deadline)); do
    if curl "${curl_opts[@]}" "${resolve[@]}" --fail "$https/dossier-invite.html" -o "$temp/page" 2>/dev/null \
        && cmp -s "$temp/page" "$kit/site/dossier-invite.html"; then
        ready=yes
        break
    fi
    sleep 2
done
[[ $ready == yes ]] || die "La page invitée et son certificat public restent à vérifier."
listeners 443 "${ids[tls]}" yes
listeners 18261 "${ids[web]}" yes
http=$(ss -H -ltnp 'sport = :80')
if [[ -n $http ]]; then
    for role in tls web; do
        tasks=$(docker top "${ids[$role]}" -eo pid)
        HTTP="$http" TASKS="$tasks" python3 -c 'import os,re,sys; sys.exit(bool(set(os.environ["TASKS"].split()) & set(re.findall(r"pid=(\d+)", os.environ["HTTP"]))))' \
            || die "Un service du dossier utilise aussi le port 80."
    done
fi
for action in upload request-code; do
    status=$(curl "${curl_opts[@]}" "${resolve[@]}" -o /dev/null -w '%{http_code}' \
        -H 'Content-Type: application/json' --data '{}' "$https/v1/$action")
    [[ $status == 404 ]] || die "La route $action doit rester fermée (HTTP $status)."
done
closed_portal
echo "HTTPS prêt sur ce VPS : certificat accepté, page invitée identique, dépôt et demandes de code fermés (404), envois désactivés."
