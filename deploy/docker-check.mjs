import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {MongoClient} from 'mongodb';

const base = process.env.TEST_URL || 'http://localhost:8080';
const submit = (route, payload, cookie) => fetch(base+route, {
  method:'POST',
  headers:{'content-type':'application/json', ...(cookie && {cookie})},
  body:JSON.stringify(payload)
});

async function graphResponse(query,variables,cookie,operationName) {
  const response = await submit('/graphql',{query,variables,operationName},cookie);
  assert.equal(response.status,200);
  return response.json();
}

async function graphql(query,variables,cookie,operationName) {
  const body = await graphResponse(query,variables,cookie,operationName);
  assert.equal(body.errors,undefined,JSON.stringify(body.errors));
  return body.data;
}

async function withMongo(service,database,check) {
  const client = await new MongoClient(process.env['MONGO_'+service+'_URL'],{serverSelectionTimeoutMS:3000}).connect();
  try { await check(client.db(database)); }
  finally { await client.close(); }
}

const menuQuery = 'query Menu($restaurant: ID!) { dishes: menu(restaurant: $restaurant) { id restaurant title price category size description photo badge } }';

if (process.argv[2] === 'contract') {
  const schema = await graphql('{ __schema { queryType { fields { name } } mutationType { fields { name } } } }');
  assert.deepEqual(schema.__schema.queryType.fields.map(field => field.name).sort(),['menu','orders']);
  assert.deepEqual(schema.__schema.mutationType.fields.map(field => field.name).sort(),['advance','create']);

  const selected = await graphql(menuQuery+' query Other { orders { id } }',{restaurant:'r1'},undefined,'Menu');
  assert.equal(selected.dishes.length,18);
  assert.deepEqual(Object.keys(selected.dishes[0]),['id','restaurant','title','price','category','size','description','photo','badge']);
  const projection = await graphql('{ showcase: menu(restaurant: "r1") { ...Title } } fragment Title on Dish { title }');
  assert.deepEqual(Object.keys(projection.showcase[0]),['title']);

  const invalidCases = [
    ['{ menu(restaurant: "r1") { unknownField } }',{},/Cannot query field/],
    [menuQuery,{},/was not provided/],
    ['mutation { advance(id: "123", version: 1, status: UNKNOWN) { id } }',{},/does not exist in "Status"/],
    ['mutation { create(restaurant: "r1", address: "Address", items: [{id:"pasta"}], key:"key") { id } }',{},/required type "Int!" was not provided/]
  ];
  for (const [query,variables,error] of invalidCases) {
    const response = await graphResponse(query,variables);
    assert.equal(response.data,undefined);
    assert.match(response.errors[0].message,error);
  }
  console.log('PASS GraphQL: схема, выбор операции, псевдоним, фрагмент, обязательные переменные, входные поля и enum');
} else if (process.argv[2] === 'benchmark') {
  const parallel = 10;
  async function fetchMenu() {
    const start = performance.now();
    const data = await graphql(menuQuery,{restaurant:'r1'});
    assert.equal(data.dishes.length,18);
    return performance.now()-start;
  }
  const batch = () => Promise.all(Array.from({length:parallel},fetchMenu));
  for (let i=0;i<2;i++) await batch();
  const times = [];
  for (let i=0;i<10;i++) times.push(...await batch());
  times.sort((a,b)=>a-b);
  console.log('NF1 Compose: 20 warm-up, 100 measured, concurrency=10, p50='+times[49].toFixed(2)+' ms, p95='+times[94].toFixed(2)+' ms, threshold=300 ms');
  assert.ok(times[94] <= 300,'NF1: p95 превышает 300 мс');
} else if (process.argv[2] === 'seed') {
  const email = 'docker-'+randomUUID()+'@example.test';
  const registration = await submit('/auth/register',{email,name:'Docker check',password:randomUUID()});
  assert.equal(registration.status,201);
  const cookie = registration.headers.get('set-cookie').split(';')[0];
  const {account} = await registration.json();
  const {create:order} = await graphql(
    'mutation ($key: ID!) { create(restaurant: "r1", address: "Учебная улица, 4", items: [{ id: "pasta", qty: 2 }], key: $key) { id total status } }',
    {key:randomUUID()},cookie);
  assert.deepEqual([order.total,order.status],[78000,'NEW']);

  await Promise.all([
    withMongo('IDENTITY','identity',async db => {
      assert.equal((await db.collection('accounts').findOne({_id:email})).id,account.id);
      assert.ok(await db.collection('sessions').findOne({email,expiresAt:{$gt:new Date()}}));
    }),
    withMongo('ORDERS','delivery',async db => {
      assert.equal((await db.collection('orders').findOne({_id:order.id})).owner,account.id);
    }),
    withMongo('CATALOG','catalog',async db => {
      assert.equal(await db.collection('dishes').countDocuments(),36);
    })
  ]);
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
  throw new Error('Ожидается contract, benchmark, seed или verify');
}
