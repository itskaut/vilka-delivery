export async function openStore() {
  if (process.env.MONGO_URL) {
    const {MongoClient} = await import('mongodb');
    const client = new MongoClient(process.env.MONGO_URL,{serverSelectionTimeoutMS:3000});
    await client.connect();
    const col = client.db('delivery').collection('orders');
    await col.createIndex({owner:1,key:1},{unique:true});
    await col.createIndex({restaurant:1,status:1});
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
