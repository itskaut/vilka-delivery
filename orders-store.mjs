import {connectMongo} from './mongo-connect.mjs';

async function migrateLegacyOrders(client, db) {
  const migrations = db.collection('_migrations');
  const migration = {_id: 'delivery.orders'};
  if (await migrations.findOne(migration)) return;

  const legacy = client.db('delivery').collection('orders');
  if (!await legacy.findOne({}, {projection: {_id: 1}})) return;

  // If startup was interrupted, copy the remaining records and keep newer versions.
  await legacy.aggregate([{$merge: {
    into: {db: db.databaseName, coll: 'orders'},
    on: '_id',
    whenMatched: 'keepExisting',
    whenNotMatched: 'insert'
  }}]).toArray();
  await migrations.updateOne(migration, {$setOnInsert: {completedAt: new Date()}}, {upsert: true});
  console.info('[Orders] Перенос delivery.orders в orders.orders завершён.');
}

export async function openOrdersStore() {
  if (process.env.MONGO_URL) {
    const client = await connectMongo(process.env.MONGO_URL, 'Orders');
    const db = client.db('orders');
    const col = db.collection('orders');
    await col.createIndex({owner:1,key:1},{unique:true});
    await col.createIndex({restaurant:1,status:1});
    await migrateLegacyOrders(client, db);
    return {
      get:id=>col.findOne({_id:id}), byKey:(owner,key)=>col.findOne({owner,key}),
      list:()=>col.find().sort({created:-1,_id:1}).toArray(),
      async put(o) {
        try { await col.insertOne({...o,_id:o.id}); return o; }
        catch(e) { if(e.code !== 11000) throw e; return col.findOne({owner:o.owner,key:o.key}); }
      },
      async change(o,v) {
        const { _id, ...fields } = o;
        return (await col.updateOne({_id:o.id,version:v},{$set:fields})).modifiedCount === 1;
      }
    };
  }
  const {DatabaseSync} = await import('node:sqlite');
  const db = new DatabaseSync(process.env.DB_FILE || 'demo.sqlite');
  db.exec('CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, owner TEXT, key TEXT, version INTEGER, data TEXT, UNIQUE(owner,key))');
  function parse(row) { return row && JSON.parse(row.data); }
  const byKey = (owner,key)=>parse(db.prepare('SELECT data FROM orders WHERE owner=? AND key=?').get(owner,key));
  return {
    get:id=>parse(db.prepare('SELECT data FROM orders WHERE id=?').get(id)), byKey,
    list:()=>db.prepare('SELECT data FROM orders ORDER BY rowid DESC').all().map(parse),
    put(o) {
      db.prepare('INSERT INTO orders VALUES(?,?,?,?,?) ON CONFLICT(owner,key) DO NOTHING').run(o.id,o.owner,o.key,o.version,JSON.stringify(o));
      return byKey(o.owner,o.key);
    },
    change(o,v) {
      return db.prepare('UPDATE orders SET data=?,version=? WHERE id=? AND version=?').run(JSON.stringify(o),o.version,o.id,v).changes === 1;
    }
  };
}
