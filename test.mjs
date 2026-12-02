import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {documents} from './public/operations.mjs';
const local = !process.env.TEST_URL;
const base = process.env.TEST_URL || 'http://127.0.0.1:18180';
const dir = await mkdtemp(join(tmpdir(),'restaurant-test-'));
let child;
async function boot() {
  child = spawn(process.execPath,['start.mjs'],{cwd:new URL('.',import.meta.url),stdio:'ignore',env:{...process.env,
    PORT:'18180',CATALOG_PORT:'18181',ORDERS_PORT:'18182',CATALOG_URL:'http://127.0.0.1:18181',ORDERS_URL:'http://127.0.0.1:18182',DB_FILE:join(dir,'test.sqlite'),AUTH_DB_FILE:join(dir,'auth.sqlite'),DEMO_ACCOUNTS:'1',SECURE_COOKIES:'0'}});
  for(let i=0;i<80;i++) {
    if(child.exitCode!==null) throw Error('Не удалось запустить тестовый стенд');
    try { await Promise.all([18180,18181,18182].map(async p=>assert.equal((await fetch('http://127.0.0.1:'+p+'/health')).status,200)));return; } catch {await new Promise(r=>setTimeout(r,75));}
  }
  throw Error('Стенд не готов');
}
async function stop() {
  if(child && child.exitCode===null && child.signalCode===null){const exited=once(child,'exit');child.kill();await exited;}
}
const cookies = new Map();
const demoPassword = 'VilkaDemo2026!';
async function auth(path, body, cookie) {
  const headers = {'content-type':'application/json'};
  if (cookie) headers.cookie = cookie;
  return fetch(base+'/auth/'+path,body === undefined ? {headers} : {method:'POST',headers,body:JSON.stringify(body)});
}
const cookieOf = response => response.headers.get('set-cookie').split(';')[0];
async function signIn(login) {
  const response = await auth('login',{email:login+'@vilka.test',password:demoPassword});
  assert.equal(response.status,200);
  cookies.set(login,cookieOf(response));
}
async function call(op,vars,token='client-1') {
  const headers={'content-type':'application/json'};
  if (cookies.has(token)) headers.cookie = cookies.get(token);
  const r=await fetch(base+'/graphql',{method:'POST',headers,body:JSON.stringify({query:documents[op],variables:vars})});
  const body=await r.json(); if(body.error || body.errors) throw Error(body.error || body.errors[0].message);
  return body.data[op];
}
let count=0;async function check(title,work){await work();console.log('PASS',++count,title);}
try {
  if(local) await boot();
  let registeredCookie;
  const signup={name:'Учебный клиент',email:randomUUID()+'@example.test',password:'ExamplePass17!',role:'restaurant'};
  await check('Гость видит меню, для заказов нужен вход',async()=>{
    assert.equal((await call('menu',{restaurant:'r1'},'guest')).length,18);
    await assert.rejects(call('orders',{},'guest'),/Войдите/);
    const r=await fetch(base+'/graphql',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer kitchen-1'},body:JSON.stringify({query:documents.orders})});
    assert.match(JSON.stringify(await r.json()),/Войдите/);
  });
  await check('Регистрация, уникальная почта и роль клиента',async()=>{
    const r=await auth('register',signup);
    assert.equal(r.status,201);
    assert.match(r.headers.get('set-cookie'),/HttpOnly; SameSite=Strict; Max-Age=28800/);
    const {account}=await r.json();
    assert.equal(account.role,'customer');
    assert.equal(account.digest,undefined);
    registeredCookie=cookieOf(r);
    assert.equal((await (await auth('me',undefined,registeredCookie)).json()).account.id,account.id);
    assert.equal((await auth('register',{...signup,email:signup.email.toUpperCase()})).status,409);
  });
  await check('Проверка пароля, повторный вход и отзыв сессии',async()=>{
    assert.equal((await auth('login',{...signup,password:'BadPassword17!'})).status,401);
    const r=await auth('login',signup,registeredCookie);
    assert.equal(r.status,200);
    assert.notEqual(cookieOf(r),registeredCookie);
    assert.equal((await (await auth('me',undefined,registeredCookie)).json()).account,null);
    registeredCookie=cookieOf(r);
    assert.equal((await auth('logout',{},registeredCookie)).status,200);
    assert.equal((await (await auth('me',undefined,registeredCookie)).json()).account,null);
    registeredCookie=cookieOf(await auth('login',signup));
  });
  for (const login of ['client-1','client-2','kitchen-1','kitchen-2','courier-1','courier-2']) await signIn(login);
  const input={restaurant:'r1',address:'Учебный проспект, 10',items:[{id:'pasta',qty:2},{id:'lemon',qty:1}],key:randomUUID()};
  let order,courier;
  await check('Витрина отдаёт страницу, клиентский скрипт и изображения',async()=>{
    const page=await fetch(base);
    assert.ok((await page.text()).includes('Поиск по меню'));
    const script=await fetch(base+'/app.mjs');
    assert.match(script.headers.get('content-type'),/javascript/);
    const menu=await call('menu',{restaurant:'r1'});
    const photo=await fetch(base+'/photos/'+menu[0].photo+'.webp');
    assert.equal(photo.headers.get('content-type'),'image/webp');
    assert.ok((await photo.arrayBuffer()).byteLength>1000);
  });
  const advance=(status,token,version=order.version)=>call('advance',{status,id:order.id,version},token);
  await check('Меню двух ресторанов',async()=>{
    for (const restaurant of ['r1','r2']) {
      const dishes = await call('menu',{restaurant});
      assert.equal(dishes.length,18);
      assert.equal(new Set(dishes.map(d=>d.category)).size,5);
      assert.ok(dishes.every(d=>d.description && d.size && Number.isInteger(d.price)));
    }
  });
  await check('Сумма снимков цен и начальный статус',async()=>{order=await call('create',input);assert.equal(order.total,93000);assert.equal(order.status,'NEW');assert.equal(order.version,1);
    cookies.set('registered',registeredCookie);
    const own=await call('create',{...input,key:randomUUID()},'registered');
    assert.ok((await call('orders',{},'registered')).some(o=>o.id===own.id));
    assert.ok(!(await call('orders',{},'registered')).some(o=>o.id===order.id));
  });
  await check('Повтор и конфликт ключа',async()=>{assert.equal((await call('create',input)).id,order.id);await assert.rejects(call('create',{...input,address:'Другой адрес, 10'}),/Ключ/);});
  await check('Пустая корзина, чужое блюдо и неверное количество',async()=>{
    for(const items of [[],[{id:'ramen',qty:1}],[{id:'pasta',qty:0}]]) await assert.rejects(call('create',{...input,items,key:randomUUID()}));
  });
  await check('Изоляция участников',async()=>{
    for(const t of ['client-2','kitchen-2','courier-1']) assert.ok(!(await call('orders',{},t)).some(o=>o.id===order.id));
    await assert.rejects(advance('COOKING','kitchen-2')); await assert.rejects(call('orders',{},'unknown'));
  });
  await check('Пропуск стадии и устаревшая версия',async()=>{await assert.rejects(advance('READY','kitchen-1'));order=await advance('COOKING','kitchen-1');await assert.rejects(advance('READY','kitchen-1',1));});
  await check('Выдача и ограничение доступа к адресу',async()=>{order=await advance('READY','kitchen-1');assert.notEqual((await call('orders',{},'courier-1')).find(x=>x.id===order.id).address,input.address);});
  await check('Конкурентное назначение двух курьеров',async()=>{
    const tokens=['courier-1','courier-2'];
    const race=await Promise.allSettled(tokens.map(t=>advance('ON_WAY',t)));
    assert.equal(race.filter(x=>x.status==='fulfilled').length,1);
    const i=race.findIndex(x=>x.status==='fulfilled');order=race[i].value;courier=tokens[i];assert.equal(order.address,input.address);
    await assert.rejects(advance('DELIVERED',tokens[1-i]));
  });
  await check('Доставка и пять записей истории',async()=>{order=await advance('DELIVERED',courier);assert.deepEqual(order.history.map(x=>x.status),['NEW','COOKING','READY','ON_WAY','DELIVERED']);assert.equal(order.version,5);});
  await check('Комментарий и отмена на стороне ресторана',async()=>{
    const note='Домофон не работает';
    let job=await call('create',{...input,key:randomUUID(),note});
    assert.equal(job.note,note);
    const command=(status,token)=>call('advance',{status,id:job.id,version:job.version},token);
    job=await command('COOKING','kitchen-1');
    await assert.rejects(command('CANCELLED','client-1'));
    job=await command('CANCELLED','kitchen-1');
    assert.equal(job.history.at(-1).status,'CANCELLED');
    await assert.rejects(command('READY','kitchen-1'));
  });
  await check('Отмена нового заказа клиентом',async()=>{
    const newOrder=await call('create',{...input,key:randomUUID()});
    const variables={id:newOrder.id,version:newOrder.version,status:'CANCELLED'};
    await assert.rejects(call('advance',variables,'client-2'));
    const withdrawn=await call('advance',variables);
    assert.equal(withdrawn.status,'CANCELLED');
    await assert.rejects(call('advance',{...variables,version:withdrawn.version,status:'COOKING'},'kitchen-1'));
  });
  await check('Курьер видит комментарий только после назначения',async()=>{
    let job=await call('create',{...input,key:randomUUID(),note:'Позвоните по приезде'});
    const command=(status,token)=>call('advance',{status,id:job.id,version:job.version},token);
    job=await command('COOKING','kitchen-1');
    job=await command('READY','kitchen-1');
    const before=(await call('orders',{},'courier-1')).find(o=>o.id===job.id);
    assert.equal(before.note,null);
    job=await command('ON_WAY','courier-1');
    assert.equal(job.note,'Позвоните по приезде');
    assert.ok(!(await call('orders',{},'courier-2')).some(o=>o.id===job.id));
  });
  if(local) await check('Сохранность после перезапуска трёх процессов',async()=>{await stop();await boot();assert.equal((await call('orders',{})).find(x=>x.id===order.id).status,'DELIVERED');assert.equal((await (await auth('me',undefined,registeredCookie)).json()).account.email,signup.email);});
  const times=[];
  for(let batch=0;batch<10;batch++) await Promise.all(Array.from({length:10},async()=>{const t=performance.now();await call('menu',{restaurant:'r1'},'guest');times.push(performance.now()-t)}));
  times.sort((a,b)=>a-b);
  console.log('Чтение меню: 100 запросов, серии по 10, p50='+times[49].toFixed(1)+' мс, p95='+times[94].toFixed(1)+' мс');
} finally {await stop();await rm(dir,{recursive:true,force:true});}
