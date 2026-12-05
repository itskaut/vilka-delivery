#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
cluster="vilka-check-$$-${RANDOM}"
export KUBECONFIG
KUBECONFIG="$(mktemp)"
namespace=vilka-check
kube() { kubectl -n "$namespace" "$@"; }

cleanup() {
  local result=$?
  trap - EXIT
  if ((result != 0)); then
    kube get pods,svc,pvc -o wide >&2 || true
    kube get events --sort-by=.lastTimestamp >&2 || true
    for service in gateway orders catalog mongo; do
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
docker build -t delivery-course:1 .
kind load docker-image --name "$cluster" delivery-course:1
kubectl create namespace "$namespace"
kube apply -f deploy/kubernetes.yaml
kube wait --for=condition=available deployment --all --timeout=240s
kube get deployments,services,pvc
[[ "$(kube get pvc orders-data -o jsonpath='{.status.phase}')" == Bound ]]
volume="$(kube get pvc orders-data -o jsonpath='{.spec.volumeName}')"
kube exec deployment/gateway -- env TEST_URL=http://gateway:8080 node test.mjs
fixture="$(kube exec deployment/gateway -- node deploy/docker-check.mjs seed)"
echo 'PASS Kubernetes 1: GraphQL и записи MongoDB проверены, постоянный том подключён.'

for service in gateway orders catalog mongo; do
  kube rollout restart "deployment/$service"
done
for service in mongo catalog orders gateway; do
  kube rollout status "deployment/$service" --timeout=240s
done
[[ "$(kube get pvc orders-data -o jsonpath='{.spec.volumeName}')" == "$volume" ]]
kube exec deployment/gateway -- node deploy/docker-check.mjs verify "$fixture"
echo 'PASS Kubernetes 2: заказ и сессия пережили перезапуск Deployment, том сохранился.'
