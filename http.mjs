import http from 'node:http';
export function fail(message, code = 400) {
  throw Object.assign(new Error(message), {code});
}
export async function readBody(req) {
  let chunks = [], size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) fail('Слишком большой запрос', 413);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()); }
  catch { fail('Ожидается JSON'); }
}
export function json(res, value, code = 200) {
  res.writeHead(code, {'content-type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(value));
}
export function serve(port, handler) {
  const app = http.createServer(async (req,res) => {
    try {
      if (req.url === '/health') return json(res, {ok:true});
      await handler(req,res);
    } catch (e) {
      const code = Number.isInteger(e.code) && e.code >= 400 && e.code <= 599 ? e.code : 500;
      if(code === 500) console.error(e);
      json(res, {error:code === 500 ? 'Ошибка сервиса' : e.message}, code);
    }
  });
  app.listen(port, process.env.BIND || '127.0.0.1', () => console.log('Готов порт', port));
}
export async function request(url, init) {
  try { return await fetch(url, {...init, signal:AbortSignal.timeout(3500)}); }
  catch { fail('Сервис временно недоступен', 503); }
}
export async function internal(url, init) {
  const response = await request(url, init);
  const data = await response.json();
  if (!response.ok) fail(data.error || 'Ошибка сервиса', response.status);
  return data;
}
