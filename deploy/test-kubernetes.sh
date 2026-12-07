#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
cluster="vilka-check-$$-${RANDOM}"
export KUBECONFIG
KUBECONFIG="$(mktemp)"
namespace=delivery-course
kube() { kubectl -n "$namespace" "$@"; }

cleanup() {
  local result=$?
  trap - EXIT
  if ((result != 0)); then
    kube get pods,svc,pvc -o wide >&2 || true
    kube get events --sort-by=.lastTimestamp >&2 || true
    for service in gateway orders catalog identity mongo catalog-mongo identity-mongo; do
      kube logs "deployment/$service" --tail=45 >&2 || true
    done
  fi
  if ! kind delete cluster --name "$cluster"; then
    echo "Не удалось удалить тестовый кластер $cluster" >&2
    ((result != 0)) || result=1
  fi
  rm -f "$KUBECONFIG"
  exit "$result"
}
trap cleanup EXIT

kind create cluster --name "$cluster" --wait 120s
bash deploy/build-images.sh check
kind load docker-image --name "$cluster" vilka-gateway:1 vilka-auth:1 vilka-orders:1 vilka-catalog:1 vilka-check:1
kubectl create namespace "$namespace"
kube apply -f deploy/kubernetes.yaml
kube wait --for=condition=available deployment --all --timeout=240s
kube get deployments,services,pvc
volumes="$(kube get pvc orders-data catalog-data identity-data -o jsonpath='{range .items[*]}{.spec.volumeName}{"\n"}{end}')"
kube run verification --image=vilka-check:1 --image-pull-policy=IfNotPresent --restart=Never \
  --env=TEST_URL=http://gateway:8080 \
  --env=MONGO_ORDERS_URL=mongodb://mongo:27017 \
  --env=MONGO_CATALOG_URL=mongodb://catalog-mongo:27017 \
  --env=MONGO_IDENTITY_URL=mongodb://identity-mongo:27017 \
  --command -- sleep 900
kube wait --for=condition=Ready pod/verification --timeout=120s
kube exec verification -- node test.mjs
kube exec verification -- node deploy/docker-check.mjs contract
fixture="$(kube exec verification -- node deploy/docker-check.mjs seed)"
echo 'PASS Kubernetes 1: GraphQL и записи в трёх MongoDB проверены.'

for service in mongo catalog-mongo identity-mongo; do
  kube rollout restart "deployment/$service"
  kube rollout status "deployment/$service" --timeout=240s
done
for service in catalog orders identity gateway; do
  kube rollout restart "deployment/$service"
  kube rollout status "deployment/$service" --timeout=240s
done
[[ "$(kube get pvc orders-data catalog-data identity-data -o jsonpath='{range .items[*]}{.spec.volumeName}{"\n"}{end}')" == "$volumes" ]]
kube exec verification -- node deploy/docker-check.mjs verify "$fixture"
echo 'PASS Kubernetes 2: заказ и сессия пережили перезапуск, три тома сохранились.'
