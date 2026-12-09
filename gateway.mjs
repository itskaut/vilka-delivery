import {requireJsonPost} from './request-policy.mjs';
import {readFileSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {serve,json,fail,internal,readBody,request} from './http.mjs';
import {documents} from './public/operations.mjs';
const catalog = process.env.CATALOG_URL || 'http://127.0.0.1:4101';
const orders = process.env.ORDERS_URL || 'http://127.0.0.1:4102';
const identity = process.env.IDENTITY_URL || process.env.AUTH_URL || 'http://127.0.0.1:4103';
let graphql, schema;
if(process.env.FULL_GRAPHQL === '1') {
  const lib = await import('graphql');
  graphql = lib.graphql;
  schema = lib.buildSchema(readFileSync(new URL('./schema.graphql',import.meta.url),'utf8'));
}
// Accept the documents issued by the previous autonomous client during an upgrade.
const savedOperations = new Map();
for (const [operation, document] of Object.entries(documents)) {
  savedOperations.set(document, operation);
  const original = document.replace(' category size description photo badge','')
    .replace(' total note status',' total status').replace(', $note: String','').replace(', note: $note','');
  savedOperations.set(original, operation);
}
const staticFiles = {'/':['index.html','text/html'], '/app.mjs':['app.mjs','text/javascript'],
 '/operations.mjs':['operations.mjs','text/javascript'], '/style.css':['style.css','text/css']};
serve(Number(process.env.PORT || 8080),async(req,res)=>{
  if (req.method === 'GET' && /^\/photos\/[a-z-]+\.webp$/.test(req.url)) {
    const picture = await readFile(new URL('./public'+req.url,import.meta.url)).catch(error=>{
      if(error.code === 'ENOENT') fail('Фото не найдено',404);
      throw error;
    });
    res.writeHead(200,{'content-type':'image/webp','cache-control':'public, max-age=3600'});
    return res.end(picture);
  }
  if(req.method === 'GET' && Object.hasOwn(staticFiles,req.url)) {
    const [file,mime] = staticFiles[req.url];
    res.writeHead(200,{'content-type':mime+'; charset=utf-8'});
    return res.end(readFileSync(new URL('./public/'+file,import.meta.url)));
  }
  if (req.url.startsWith('/auth/')) {
    if (req.method !== 'GET' && req.method !== 'POST') fail('Нет ресурса',404);
    const headers = {
      cookie:req.headers.cookie || '',
      'x-client-address':req.socket.remoteAddress || ''
    };
    let body;
    if (req.method === 'POST') {
      requireJsonPost(req);
      headers['content-type'] = 'application/json';
      body = JSON.stringify(await readBody(req));
    }
    const response = await request(identity+req.url,{method:req.method,headers,body});
    res.setHeader('Cache-Control','no-store');
    const cookie = response.headers.get('set-cookie');
    if (cookie) res.setHeader('Set-Cookie',cookie);
    return json(res,await response.json(),response.status);
  }
  if (req.method !== 'POST' || req.url !== '/graphql') fail('Нет ресурса',404);
  requireJsonPost(req);
  res.setHeader('Cache-Control','no-store');
  const cookie = req.headers.cookie;
  const principal = cookie ? (await internal(identity+'/auth/me',{headers:{cookie}})).account : null;
  function identityHeaders() {
    if (!principal) fail('Войдите в аккаунт',401);
    const expected = req.headers['x-expected-account'];
    if (expected !== undefined && expected !== principal.id) fail('Сессия изменилась. Обновите страницу',409);
    return {'content-type':'application/json','x-role':principal.role,'x-user':principal.id};
  }
  const post = (path,args)=>internal(orders+path,{method:'POST',headers:identityHeaders(),body:JSON.stringify(args)});
  const resolvers = {
    menu:({restaurant})=>internal(catalog+'/menu?restaurant='+encodeURIComponent(restaurant)),
    orders:()=>internal(orders+'/orders',{headers:identityHeaders()}),
    create:args=>post('/orders',args),advance:args=>post('/advance',args)
  };
  const {query,variables,operationName} = await readBody(req);
  if(graphql) return json(res,await graphql({schema, source:query,rootValue:resolvers,variableValues:variables,operationName}));
  const key = savedOperations.get(query);
  if(!key) return json(res,{errors:[{message:'Автономный режим поддерживает только сохранённые операции'}]});
  try { json(res,{data:{[key]:await resolvers[key](variables || {})}}); }
  catch(e) { if (e.code === 401) fail(e.message,401); json(res,{data:null,errors:[{message:e.message}]}); }
});
