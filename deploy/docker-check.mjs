import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {MongoClient} from 'mongodb';

const base = 'http://localhost:8080';
const submit = (route, payload, cookie) => fetch(base+route, {
  method:'POST',
  headers:{'content-type':'application/json', ...(cookie && {cookie})},
  body:JSON.stringify(payload)
});

async function graphql(query,variables,cookie) {
  const response = await submit('/graphql',{query,variables},cookie);
  assert.equal(response.status,200);
  const body = await response.json();
  assert.equal(body.errors,undefined,JSON.stringify(body.errors));
  return body.data;
}

if (process.argv[2] === 'seed') {
  // A new document must be executed by graphql-js, including its response alias.
  const data = await graphql('query { showcase: menu(restaurant: "r1") { title } }');
  assert.equal(data.showcase.length,18);
  assert.deepEqual(Object.keys(data.showcase[0]),['title']);

  const email = 'docker-'+randomUUID()+'@example.test';
  const registration = await submit('/auth/register',{email,name:'Docker check',password:randomUUID()});
  assert.equal(registration.status,201);
  const cookie = registration.headers.get('set-cookie').split(';')[0];
  const {account} = await registration.json();
  const {create:order} = await graphql(
    'mutation ($key: ID!) { create(restaurant: "r1", address: "Учебная улица, 4", items: [{ id: "pasta", qty: 2 }], key: $key) { id total status } }',
    {key:randomUUID()},cookie);
  assert.deepEqual([order.total,order.status],[78000,'NEW']);

  const client = await new MongoClient(process.env.MONGO_URL,{serverSelectionTimeoutMS:3000}).connect();
  try {
    const db = client.db('delivery');
    assert.equal((await db.collection('accounts').findOne({_id:email})).id,account.id);
    assert.ok(await db.collection('sessions').findOne({email,expiresAt:{$gt:new Date()}}));
    assert.equal((await db.collection('orders').findOne({_id:order.id})).owner,account.id);
  } finally { await client.close(); }
  // The runner passes this fixture in memory with command substitution.
  console.log(JSON.stringify({cookie,email,orderId:order.id}));
} else if (process.argv[2] === 'verify') {
  const {cookie,email,orderId} = JSON.parse(process.argv[3]);
  const response = await fetch(base+'/auth/me',{headers:{cookie}});
  assert.equal(response.status,200);
  assert.equal((await response.json()).account?.email,email);
  const {orders} = await graphql('query { orders { id status total } }',{},cookie);
  assert.deepEqual(orders.find(order=>order.id===orderId),{id:orderId,status:'NEW',total:78000});
  console.log('PASS Docker 2: заказ и действующая сессия сохранены после пересоздания контейнеров');
} else {
  throw new Error('Ожидается seed или verify');
}
