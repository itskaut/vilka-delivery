import {mayAdvance} from "./lifecycle.ts";
import {randomUUID,createHash} from 'node:crypto';
import {serve,json,fail,internal,readBody} from './http.mjs';
import {openOrdersStore} from './orders-store.mjs';
const store = await openOrdersStore();
const catalog = process.env.CATALOG_URL || 'http://127.0.0.1:4101';
function visible(o, role, who) {
  if(role === 'customer') return o.owner === who;
  if(role === 'restaurant') return o.restaurant === who;
  return role === 'courier' && (o.status === 'READY' || o.courier === who);
}
function publicOrder(o, role) {
  const {owner,key,fingerprint,created,_id,...result} = o;
  if (role === 'courier' && !o.courier) {
    result.address = 'Адрес откроется после принятия';
    result.note = null;
  }
  return result;
}
function validateItems(items) {
  if (!Array.isArray(items) || !items.length || items.length > 20) fail('В заказе должно быть от 1 до 20 позиций');
  const ids = new Set();
  for(const item of items) {
    if (!item || typeof item.id !== 'string' || ids.has(item.id) || !Number.isInteger(item.qty) || item.qty < 1 || item.qty > 20)
      fail('Проверьте блюда и количество (1–20)');
    ids.add(item.id);
  }
  return items.map(({id,qty})=>({id,qty})).sort((a,b)=>a.id.localeCompare(b.id));
}
async function create(input, who) {
  const {restaurant,key} = input;
  const address = typeof input.address === 'string' ? input.address.trim() : '';
  if (address.length < 5 || address.length > 160 || !/^[a-zA-Z0-9-]{8,80}$/.test(String(key)) || typeof key !== 'string') fail('Проверьте адрес и ключ запроса');
  if (input.note != null && typeof input.note !== 'string') fail('Проверьте комментарий');
  const note = input.note?.trim() || null;
  if (note && note.length > 200) fail('Комментарий должен быть не длиннее 200 символов');
  const items = validateItems(input.items);
  const payload = [restaurant,address,items];
  if (note) payload.push(note);
  const fingerprint = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  let order = await store.byKey(who,key);
  if (!order) {
    const menu = await internal(catalog+'/menu?restaurant='+encodeURIComponent(restaurant));
    const lines = items.map(({id,qty})=>{
      const dish = menu.find(x=>x.id === id);
      if(!dish) fail('Блюдо отсутствует в меню ресторана');
      return {id,title:dish.title,price:dish.price,qty};
    });
    const created = new Date().toISOString();
    order = await store.put({id:randomUUID(),owner:who,key,fingerprint,restaurant,address,note,lines,
      total:lines.reduce((sum,x)=>sum+x.price*x.qty,0),status:'NEW',version:1,courier:null,created,history:[{status:'NEW',at:created}]});
  }
  if (order.fingerprint !== fingerprint) fail('Ключ уже использован для другой корзины',409);
  return publicOrder(order,'customer');
}
serve(Number(process.env.ORDERS_PORT || 4102),async(req,res)=>{
  const role = req.headers['x-role'], who = req.headers['x-user'];
  if (!who || !['restaurant','customer','courier'].includes(role)) fail('Неизвестный участник',403);
  if (req.url === '/orders' && req.method === 'GET') return json(res,(await store.list()).filter(o=>visible(o,role,who)).map(o=>publicOrder(o,role)));
  if(req.method !== 'POST') fail('Нет ресурса',404);
  const input = await readBody(req);
  if (req.url === '/orders') {
    if(role !== 'customer') fail('Только клиент может оформить заказ',403);
    return json(res,await create(input,who));
  }
  if(req.url !== '/advance') fail('Нет ресурса',404);
  const o = await store.get(input.id);
  if(!o || !visible(o,role,who)) fail('Заказ недоступен',404);
  if(input.version !== o.version) fail('Версия устарела. Обновите список',409);
  const next = input.status;
  if(!mayAdvance(o.status,next,role)) fail('Переход запрещён',409);
  const changed = {...o,status:next,version:o.version+1,courier:next === 'ON_WAY' ? who : o.courier,
    history:[...o.history,{status:next,at:new Date().toISOString()}]};
  if(!await store.change(changed,o.version)) fail('Заказ уже изменён',409);
  json(res,publicOrder(changed,role));
});
