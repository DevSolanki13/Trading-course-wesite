#!/usr/bin/env bash
set -euo pipefail
umask 077

repository=https://github.com/DevSolanki13/Trading-course-wesite
cd /opt/indianxtrade-academy
compose=(docker compose --project-name indianxtrade-academy)
state_directory=/var/lib/academy-vps-deploy
exec 9>"$state_directory/lock"
flock -n 9 || exit 0

read -r revision ref < <(git ls-remote --exit-code "$repository.git" refs/heads/main)
[[ "$ref" == refs/heads/main && "$revision" =~ ^[0-9a-f]{40}$ ]]

candidate="indianxtrade-academy:$revision"
previous=$("${compose[@]}" config --images app)
if [[ "$candidate" == "$previous" ]]; then
  exit 0
fi
if [[ -f "$state_directory/rejected-revision" ]] &&
  [[ $(<"$state_directory/rejected-revision") == "$revision" ]]; then
  echo "Academy revision $revision previously failed its health check."
  exit 0
fi

temporary=$(mktemp -d "$state_directory/download.XXXXXX")
next_env=
trap 'rm -rf -- "$temporary"; if [[ -n "$next_env" ]]; then rm -f -- "$next_env"; fi' EXIT
release="academy-vps-$revision"
archive="$release.tar.gz"
release_url="$repository/releases/download/$release"
curl_options=(--silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 10)

status=$(curl "${curl_options[@]}" --max-time 30 --write-out '%{http_code}' \
  --output "$temporary/digest" "$release_url/$archive.sha256")
if [[ "$status" == 404 ]]; then
  echo "Academy main revision $revision is waiting for a verified release."
  exit 0
fi
[[ "$status" == 200 ]]
read -r digest filename extra < "$temporary/digest"
[[ "$digest" =~ ^[0-9a-f]{64}$ && "$filename" == "$archive" && -z "$extra" ]]

if ! docker image inspect "$candidate" >/dev/null 2>&1; then
  curl "${curl_options[@]}" --fail --retry 2 --max-time 300 \
    --output "$temporary/$archive" "$release_url/$archive"
  printf '%s  %s\n' "$digest" "$temporary/$archive" | sha256sum --check --status
  docker image load --input "$temporary/$archive"
fi
[[ $(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$candidate") == "$revision" ]]

next_env=$(mktemp .env.next.XXXXXX)
awk -v image="$candidate" '
  /^ACADEMY_IMAGE=/ { print "ACADEMY_IMAGE=" image; found++; next }
  { print }
  END { if (found != 1) exit 1 }
' .env > "$next_env"

ACADEMY_IMAGE="$candidate" "${compose[@]}" run --rm --no-deps -T app npm run db:migrate -- --apply
ACADEMY_IMAGE="$candidate" "${compose[@]}" run --rm --no-deps -T app npm run db:verify

up=(up --detach --no-deps --no-build --pull never --wait --wait-timeout 90 app)
if ACADEMY_IMAGE="$candidate" "${compose[@]}" "${up[@]}" && mv -f -- "$next_env" .env; then
  echo "Academy revision $revision is healthy."
else
  printf '%s\n' "$revision" > "$state_directory/rejected-revision"
  echo "Academy revision $revision failed. Restoring $previous." >&2
  ACADEMY_IMAGE="$previous" "${compose[@]}" "${up[@]}"
  exit 1
fi
