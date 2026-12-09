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
    for service in gateway orders catalog identity orders-mongo catalog-mongo identity-mongo; do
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
kind load docker-image --name "$cluster" vilka-gateway:1 vilka-identity:1 vilka-orders:1 vilka-catalog:1 vilka-check:1
kubectl create namespace "$namespace"
# Start the application first to verify retries while the database endpoints are empty.
kube apply -f deploy/kubernetes.yaml -l 'tier!=storage'
deadline=$((SECONDS + 90))
for service in catalog identity orders; do
  until logs="$(kube logs "deployment/$service" 2>/dev/null)" &&
        grep -Fq 'MongoDB ещё недоступна' <<< "$logs"; do
    if (( SECONDS >= deadline )); then
      echo "В журнале $service не зафиксирована повторная попытка подключения." >&2
      exit 1
    fi
    sleep 1
  done
done
kube apply -f deploy/kubernetes.yaml -l tier=storage
kube wait --for=condition=available deployment --all --timeout=240s
kube get deployments,pods,services,pvc
restarts="$(kube get pods -o jsonpath='{range .items[*].status.containerStatuses[*]}{.restartCount}{" "}{end}')"
if [[ "$restarts" != '0 0 0 0 0 0 0 ' ]]; then
  echo "Ожидалось семь запущенных контейнеров без перезапусков. Получено: $restarts" >&2
  exit 1
fi
echo 'PASS Kubernetes: три сервиса дождались MongoDB, перезапусков контейнеров нет.'
volumes="$(kube get pvc orders-data catalog-data identity-data -o jsonpath='{range .items[*]}{.spec.volumeName}{"\n"}{end}')"
kube run verification --image=vilka-check:1 --image-pull-policy=IfNotPresent --restart=Never \
  --env=TEST_URL=http://gateway:8080 \
  --env=MONGO_ORDERS_URL=mongodb://orders-mongo:27017 \
  --env=MONGO_CATALOG_URL=mongodb://catalog-mongo:27017 \
  --env=MONGO_IDENTITY_URL=mongodb://identity-mongo:27017 \
  --command -- sleep 900
kube wait --for=condition=Ready pod/verification --timeout=120s
kube exec verification -- node test.mjs
kube exec verification -- node deploy/docker-check.mjs contract
fixture="$(kube exec verification -- node deploy/docker-check.mjs seed)"
echo 'PASS Kubernetes 1: GraphQL и записи в трёх MongoDB проверены.'

# Prepare a record in the old database to exercise an upgrade on the same PVC.
kube exec deploy/orders-mongo -- mongosh delivery --quiet --norc --eval \
  'db.orders.insertOne({_id: "legacy-order", owner: "legacy-owner", key: "legacy-key", status: "NEW"})'

for service in orders-mongo catalog-mongo identity-mongo; do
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
kube exec deploy/orders-mongo -- mongosh orders --quiet --norc --eval \
  'quit(db.orders.countDocuments({_id: "legacy-order", owner: "legacy-owner", status: "NEW"}) === 1 ? 0 : 1)'
echo 'PASS Kubernetes: прежний заказ перенесён из delivery.orders в orders.orders.'
