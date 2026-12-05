#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 1 && ( $# != 3 || ( ${3-} != upgrade && ${3-} != rollback ) ) ]]; then
  echo "Usage: $0 CANDIDATE_IMAGE [PREVIOUS_IMAGE upgrade|rollback]" >&2
  exit 2
fi

candidate=$1
previous=${2:-}
mode=${3:-smoke}
container=
volume=
scratch=$(mktemp -d)
cleanup() {
  local failed=0
  if [[ -n $container ]]; then docker rm -f "$container" >/dev/null || failed=1; fi
  if [[ -n $volume ]]; then docker volume rm "$volume" >/dev/null || failed=1; fi
  rm -rf "$scratch" || failed=1
  if (( failed )); then exit 1; fi
}
trap cleanup EXIT
volume=$(docker volume create)
cookies=$scratch/cookies
email=smoke@example.com

start_container() {
  container=$(docker run --detach --platform linux/amd64 --init \
    --read-only --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m \
    --cap-drop ALL --security-opt no-new-privileges \
    --publish 127.0.0.1::3000 --mount "type=volume,source=$volume,target=/data" "$1")
}

wait_for_health() {
  local attempt status
  for ((attempt = 0; attempt < 60; attempt++)); do
    status=$(docker inspect --format '{{.State.Status}} {{.State.Health.Status}}' "$container")
    case $status in
      'running healthy')
        base_url=http://$(docker port "$container" 3000/tcp)
        return
        ;;
      'running starting') sleep 1 ;;
      *) break ;;
    esac
  done
  echo "Container failed to become healthy ($status)." >&2
  docker inspect --format '{{json .State.Health}}' "$container" >&2
  docker logs --tail 30 "$container" >&2
  return 1
}

request() {
  curl --noproxy '*' --fail --silent --show-error --max-time 10 "$@"
}

key_digest() {
  docker exec "$container" node -e '
    const { readFileSync, statSync } = require("node:fs");
    const { createHash } = require("node:crypto");
    const path = "/data/master-key";
    const key = Buffer.from(readFileSync(path, "utf8").trim(), "base64");
    if (key.length !== 32 || (statSync(path).mode & 0o777) !== 0o600) {
      throw new Error("Expected a 32-byte master key with mode 0600");
    }
    console.log(createHash("sha256").update(key).digest("hex"));'
}

check_persistence() {
  request --cookie "$cookies" "$base_url/api/auth/get-session" \
    | jq -e --arg email "$email" '.user.email == $email' >/dev/null
  if [[ $(key_digest) != "$original_key" ]]; then
    echo "The persisted master key changed." >&2
    return 1
  fi
}

start_container "${previous:-$candidate}"
wait_for_health
request "$base_url/api/health" | jq -e '.status == "ok"' >/dev/null
request "$base_url/" | grep -F '<div id="root"></div>' >/dev/null
password=$(openssl rand -hex 24)
printf '{"name":"Image Smoke Test","email":"%s","password":"%s"}' "$email" "$password" \
  | request --cookie-jar "$cookies" --header "Origin: $base_url" \
    --header 'Content-Type: application/json' --data-binary @- "$base_url/api/auth/sign-up/email" \
  | jq -e --arg email "$email" '.user.email == $email' >/dev/null
unset password
original_key=$(key_digest)

case $mode in
  smoke) docker restart "$container" >/dev/null ;;
  upgrade|rollback)
    docker rm -f "$container" >/dev/null
    start_container "$candidate"
    ;;
esac
wait_for_health
check_persistence

if [[ $mode == rollback ]]; then
  docker rm -f "$container" >/dev/null
  start_container "$previous"
  wait_for_health
  check_persistence
fi

echo "Image $mode passed: the server is healthy, and the account and master key survived."
