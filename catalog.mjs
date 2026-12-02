import {readFileSync} from 'node:fs';
import {serve, json, fail} from './http.mjs';
const catalog = JSON.parse(readFileSync(new URL('./catalog.json',import.meta.url)));
serve(Number(process.env.CATALOG_PORT || 4101), async (req,res) => {
  const url = new URL(req.url,'http://localhost');
  if (req.method !== 'GET' || url.pathname !== '/menu') fail('Нет ресурса',404);
  const items = catalog.filter(x => x.restaurant === url.searchParams.get('restaurant'));
  if (!items.length) fail('Ресторан не найден',404);
  json(res,items);
});
