#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
docker compose down --remove-orphans
docker compose up -d --wait --wait-timeout 240 orders-mongo identity-mongo

for collection in accounts sessions; do
  {
    printf 'const records = [];\n'
    docker compose exec -T orders-mongo mongosh delivery --quiet --norc --eval "
      db.getCollection('$collection').find().forEach(doc =>
        print('records.push(EJSON.parse(' + JSON.stringify(EJSON.stringify(doc)) + '));')
      );
    " || exit 1
    printf 'const target = db.getCollection("%s");\n' "$collection"
    cat <<'SCRIPT'
for (const {_id, ...fields} of records) {
  const existing = target.findOne({_id});
  if (existing && fields.id && existing.id !== fields.id) {
    throw new Error('В Identity уже существует учётная запись с другим идентификатором.');
  }
  target.updateOne({_id}, {$setOnInsert:fields}, {upsert:true});
}
print(target.getName() + ': проверено записей ' + records.length);
SCRIPT
  } | docker compose exec -T identity-mongo mongosh identity --quiet --norc --file /dev/stdin
done
