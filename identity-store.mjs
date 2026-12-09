import {connectMongo} from './mongo-connect.mjs';

export async function openIdentityStore() {
  if (process.env.MONGO_URL) {
    const client = await connectMongo(process.env.MONGO_URL, 'Identity');
    const db = client.db('identity');
    const accounts = db.collection('accounts');
    const sessions = db.collection('sessions');
    await sessions.createIndex({expiresAt:1},{expireAfterSeconds:0});
    return {
      get:email=>accounts.findOne({_id:email}),
      async add(account) {
        try { await accounts.insertOne({...account,_id:account.email}); return true; }
        catch(error) { if(error.code === 11000) return false; throw error; }
      },
      start:(hash,email,expiresAt)=>sessions.insertOne({_id:hash,email,expiresAt:new Date(expiresAt)}),
      async session(hash) {
        const session = await sessions.findOne({_id:hash,expiresAt:{$gt:new Date()}});
        return session ? accounts.findOne({_id:session.email}) : null;
      },
      end:hash=>sessions.deleteOne({_id:hash})
    };
  }
  const {DatabaseSync} = await import('node:sqlite');
  const db = new DatabaseSync(process.env.IDENTITY_DB_FILE || process.env.AUTH_DB_FILE || 'accounts.sqlite');
  db.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS accounts (email TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER NOT NULL)');
  const get = email => {
    const row = db.prepare('SELECT data FROM accounts WHERE email=?').get(email);
    return row && JSON.parse(row.data);
  };
  return {
    get,
    add:account=>db.prepare('INSERT OR IGNORE INTO accounts VALUES (?,?)').run(account.email,JSON.stringify(account)).changes === 1,
    start(hash,email,expiresAt) {
      db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
      db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(hash,email,expiresAt);
    },
    session(hash) {
      const row = db.prepare('SELECT email FROM sessions WHERE hash=? AND expires>?').get(hash,Date.now());
      return row && get(row.email);
    },
    end:hash=>db.prepare('DELETE FROM sessions WHERE hash=?').run(hash)
  };
}
