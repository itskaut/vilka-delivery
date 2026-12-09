#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
for service in gateway identity catalog orders "$@"; do
  docker build -f "services/$service/Dockerfile" -t "vilka-$service:1" .
done
