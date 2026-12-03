#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
docker compose version
project="vilka-check-$(date +%Y%m%d%H%M%S)-$$-${RANDOM}"
export DEMO_ACCOUNTS=1

compose() {
  docker compose -p "$project" -f compose.yaml -f deploy/ci.yaml "$@"
}
cleanup() {
  local result=$?
  trap - EXIT
  if (( result != 0 )); then
    compose ps -a >&2 || true
    compose logs --tail=80 gateway orders catalog mongo >&2 || true
  fi
  if ! compose down --volumes; then
    echo "Не удалось удалить тестовый проект $project" >&2
    (( result != 0 )) || result=1
  fi
  exit "$result"
}
trap cleanup EXIT

echo "Тестовый проект Docker Compose: $project"
compose up -d --build --wait --wait-timeout 240
compose ps
compose exec -T -e TEST_URL=http://localhost:8080 gateway node test.mjs
fixture="$(compose exec -T gateway node deploy/docker-check.mjs seed)"
echo 'PASS Docker 1: graphql-js обработал новый запрос, аккаунт, сессия и заказ найдены в MongoDB'

compose up -d --force-recreate --wait --wait-timeout 240
compose exec -T gateway node deploy/docker-check.mjs verify "$fixture"
echo 'Итог: 16 групп сквозных проверок и 2 проверки Docker пройдены.'
