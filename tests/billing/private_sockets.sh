#!/usr/bin/env bash
# From the checkout root, after building billing-test. No Compose project,
# published port, cloud configuration, production mount or persistent volume.
set -euo pipefail
if (( $# > 1 )) || [[ $# == 1 && ${1:-} != --browser ]]; then exit 2; fi
image=$(docker image inspect --format '{{.Id}}' billing-test)
tmp=$(mktemp -d /dev/shm/cp-intake-XXXXXXXXXXXX)
run=${tmp##*/}
cleanup() {
  docker rm -f "$run-browser" "$run-gateway" "$run-validator" "$run-clamd" >/dev/null 2>&1 || true
  rm -rf -- "$tmp"
}
trap cleanup EXIT
trap 'exit 1' INT TERM

# The private parent is accessible only by the runner. Its group also
# permits the image's postgres user to create sockets inside the two mounts.
for dir in engine parser; do
  install -d -m 0770 "$tmp/$dir"
  printf '%s' "$run" > "$tmp/$dir/trial"
  chmod 0640 "$tmp/$dir/trial"
done
common=(--rm --pull never --network none --read-only --cap-drop ALL
  --security-opt no-new-privileges --user postgres --group-add "$(id -g)"
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=512m,mode=1777
  --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,nodev,size=1m
  -e PYTHONPATH=/checkout -e "BILLING_SOCKET_TRIAL=$run"
  -w /checkout --entrypoint python3)
program=tests/billing/private_sockets.py
sources=()
for file in "$program" tests/billing/{cluster,scan_lab}.py services/billing/evidence.py \
            services/dossier/{clamd.conf,scanner.py,validator.py}; do
  sources+=(--mount "type=bind,src=$PWD/$file,dst=/checkout/$file,readonly")
done
engine="type=bind,src=$tmp/engine,dst=/run/cp-av"
parser="type=bind,src=$tmp/parser,dst=/run/dossier"
start_service() {
  local role=$1 path=$2
  shift 2
  docker run -d --name "$run-$role" "${common[@]}" "${sources[@]}" "$@" \
    "$image" "$program" "$role" >/dev/null
  for _ in {1..150}; do
    if [[ -S "$path" ]]; then return; fi
    sleep .1
  done
  echo "Missing isolated $role socket" >&2
  exit 1
}
start_service clamd "$tmp/engine/clamd.sock" --mount "$engine"
start_service validator "$tmp/parser/validator.sock" --mount "$engine,readonly" --mount "$parser"
docker run --name "$run-gateway" "${common[@]}" --mount "$parser,readonly" \
  --mount "type=bind,src=$PWD,dst=/checkout,readonly" "$image" "$program" gateway

if [[ ${1:-} != --browser ]]; then exit 0; fi
browser_image=$(docker image inspect --format '{{.Id}}' billing-https)
# A real interruption. Only this run's validator is stopped. Neither the browser
# nor the services can control Docker. The gateway mount stays read-only.
docker rm -f "$run-validator" >/dev/null
rm -f -- "$tmp/parser/validator.sock"
docker run -d --name "$run-browser" --pull never --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges --user postgres --group-add "$(id -g)" \
  --tmpfs /tmp:rw,mode=1777 --tmpfs /var/lib/postgresql/data \
  -e PYTHONPATH=/checkout -e "BILLING_SOCKET_TRIAL=$run" \
  --mount "$parser,readonly" --mount "type=bind,src=$PWD,dst=/checkout,readonly" \
  -w /checkout --entrypoint python3 "$browser_image" "$program" browser >/dev/null
if ! timeout 180 docker exec "$run-browser" sh -ec \
    'until test -f /tmp/cp-observed-outage; do sleep .2; done'; then
  docker logs "$run-browser"
  exit 1
fi
start_service validator "$tmp/parser/validator.sock" --mount "$engine,readonly" --mount "$parser"
docker exec "$run-browser" touch /tmp/cp-validator-ready
status=$(timeout 150 docker wait "$run-browser")
docker logs "$run-browser"
[[ $status == 0 ]]
