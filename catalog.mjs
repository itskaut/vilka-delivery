import {readFileSync} from 'node:fs';
import {serve, json, fail} from './http.mjs';
const seed = JSON.parse(readFileSync(new URL('./catalog.json',import.meta.url)));
let menu = restaurant => seed.filter(dish => dish.restaurant === restaurant);

if (process.env.MONGO_URL) {
  const {MongoClient} = await import('mongodb');
  const client = await new MongoClient(process.env.MONGO_URL,{serverSelectionTimeoutMS:3000}).connect();
  const dishes = client.db('catalog').collection('dishes');
  await dishes.createIndex({restaurant:1,position:1});
  await dishes.bulkWrite(seed.map((dish, position) => ({
    updateOne: {
      filter: {_id: dish.id},
      update: {$setOnInsert: {...dish,position}},
      upsert: true
    }
  })));
  menu = restaurant => dishes.find({restaurant},{projection:{_id:0,position:0}}).sort({position:1}).toArray();
}
serve(Number(process.env.CATALOG_PORT || 4101), async (req,res) => {
  const url = new URL(req.url,'http://localhost');
  if (req.method !== 'GET' || url.pathname !== '/menu') fail('Нет ресурса',404);
  const items = await menu(url.searchParams.get('restaurant'));
  if (!items.length) fail('Ресторан не найден',404);
  json(res,items);
});
