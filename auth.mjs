import {createHash,randomBytes,randomUUID,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {fail,json,readBody} from './http.mjs';
import {openAuthStore} from './auth-store.mjs';

const derive = promisify(scrypt);
const maxAge = 8 * 60 * 60;
const cookieName = 'vilka_session';
const invalidCredentials = 'Неверная почта или пароль';
const demoAccounts = [
  ['client-1','c1','customer','Клиент 1'],['client-2','c2','customer','Клиент 2'],
  ['kitchen-1','r1','restaurant','Кухня «Тесто»'],['kitchen-2','r2','restaurant','Кухня «Пар»'],
  ['courier-1','k1','courier','Курьер 1'],['courier-2','k2','courier','Курьер 2']
];
const hashToken = token => createHash('sha256').update(token).digest('hex');
const publicAccount = account => account ? {id:account.id,email:account.email,name:account.name,role:account.role} : null;
function sessionToken(req) {
  const match = req.headers.cookie?.match(/(?:^|;\s*)vilka_session=([a-f0-9]{64})(?=;|$)/);
  return match && match[1];
}
function setCookie(res, token, age) {
  const secure = process.env.SECURE_COOKIES === '1' ? '; Secure' : '';
  res.setHeader('Set-Cookie',`${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`);
}
async function accountRecord(email,password,name,role,id) {
  const salt = randomBytes(16).toString('hex');
  const digest = (await derive(password,salt,64)).toString('hex');
  return {id,email,name,role,salt,digest};
}
function credentials(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 128)
    fail('Укажите корректную почту и пароль от 8 до 128 символов');
  return {email,password};
}
export function requireJsonPost(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') fail('Запрос с другого сайта отклонён',403);
  const origin = req.headers.origin;
  const allowed = process.env.WEB_ORIGIN;
  if (origin && (allowed ? origin !== allowed : !['http://','https://'].some(scheme=>origin === scheme + req.headers.host)))
    fail('Запрос с другого сайта отклонён',403);
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) fail('Ожидается application/json',415);
}
export async function openAuth() {
  const store = await openAuthStore();
  if (process.env.DEMO_ACCOUNTS === '1' || (process.env.DEMO_ACCOUNTS === undefined && (process.env.BIND || '127.0.0.1') === '127.0.0.1')) {
    for (const [login,id,role,name] of demoAccounts) {
      const email = login + '@vilka.test';
      if (!await store.get(email)) await store.add(await accountRecord(email,'VilkaDemo2026!',name,role,id));
    }
  }
  let pending = 0;
  let windowStart = Date.now();
  const attempts = new Map();
  function limit(req) {
    if (Date.now() - windowStart >= 60000) {
      attempts.clear();
      windowStart = Date.now();
    }
    const key = req.socket.remoteAddress || '';
    const count = attempts.get(key) || 0;
    if (count >= 30 || pending >= 4) fail('Слишком много попыток. Попробуйте позже',429);
    attempts.set(key,count + 1);
  }
  async function current(req) {
    const token = sessionToken(req);
    return token ? await store.session(hashToken(token)) : null;
  }
  async function end(req) {
    const token = sessionToken(req);
    if (token) await store.end(hashToken(token));
  }
  async function route(req,res) {
    res.setHeader('Cache-Control','no-store');
    if (req.method === 'GET' && req.url === '/auth/me') return json(res,{account:publicAccount(await current(req))});
    if (req.method !== 'POST' || !['/auth/register','/auth/login','/auth/logout'].includes(req.url)) fail('Нет ресурса',404);
    requireJsonPost(req);
    if (req.url === '/auth/logout') {
      await end(req);
      setCookie(res,'',0);
      return json(res,{ok:true});
    }
    limit(req);
    pending++;
    try {
      const body = await readBody(req);
      const {email,password} = credentials(body);
      let account;
      if (req.url === '/auth/register') {
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (!name || name.length > 60) fail('Укажите имя длиной от 1 до 60 символов');
        if (email.endsWith('@vilka.test')) fail('Этот домен зарезервирован для демонстрации');
        account = await accountRecord(email,password,name,'customer',randomUUID());
        if (!await store.add(account)) fail('Аккаунт с такой почтой уже есть. Войдите.',409);
      } else {
        account = await store.get(email);
        const digest = await derive(password,account?.salt || '00000000000000000000000000000000',64);
        if (!timingSafeEqual(digest,Buffer.from(account?.digest || '0'.repeat(128),'hex')) || !account)
          fail(invalidCredentials,401);
      }
      const token = randomBytes(32).toString('hex');
      await end(req);
      await store.start(hashToken(token),account.email,Date.now()+maxAge*1000);
      setCookie(res,token,maxAge);
      return json(res,{account:publicAccount(account)},req.url === '/auth/register' ? 201 : 200);
    } finally { pending--; }
  }
  return {current,route};
}
