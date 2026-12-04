#!/usr/bin/env bash
set -euo pipefail

image=${1:?Pass the Academy Docker image to test}
network="academy-image-smoke-$$"
database="$network-postgres"
app="$network-app"
cleanup() {
  docker rm -fv "$app" "$database" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create "$network" >/dev/null
docker run -d --name "$database" --network "$network" --network-alias postgres \
  -e POSTGRES_DB=academy_db -e POSTGRES_USER=academy_smoke \
  -e POSTGRES_PASSWORD=academy-smoke-local postgres:16 >/dev/null
for _ in {1..45}; do
  if docker exec "$database" pg_isready -h 127.0.0.1 -U academy_smoke -d academy_db >/dev/null; then
    break
  fi
  sleep 1
done
docker exec "$database" pg_isready -h 127.0.0.1 -U academy_smoke -d academy_db

app_opts=(--network "$network"
  -e DATABASE_URL=postgresql://academy_smoke:academy-smoke-local@postgres:5432/academy_db
  -e DB_MODE=postgres -e PROJECT_STAGE=vps -e LOCAL_DEMO=false
  -e AUTH_JWT_SECRET=academy-smoke-signing-secret-local-only
  -e UPI_PAYMENTS_ENABLED=off)
docker run --rm "${app_opts[@]}" "$image" npm run db:migrate -- --apply
docker run --rm "${app_opts[@]}" "$image" npm run db:verify
docker run -d --name "$app" "${app_opts[@]}" -p 127.0.0.1::3000 "$image" >/dev/null

origin="http://$(docker port "$app" 3000/tcp)"
health=
for _ in {1..45}; do
  if health=$(curl -fsS --max-time 3 "$origin/api/health" 2>/dev/null); then
    break
  fi
  sleep 1
done
if [[ "$health" != *'"status":"ok"'* || "$health" != *'"checkoutEnabled":false'* ]]; then
  docker logs "$app" >&2
  exit 1
fi
curl -fsS --max-time 10 "$origin/courses/basic-to-advance" >/dev/null
[[ $(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$origin/api/learning/library") == 401 ]]
echo 'Academy image passed the PostgreSQL, storefront, and access checks.'
