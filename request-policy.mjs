import {fail} from './http.mjs';

export function requireJsonPost(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') fail('Запрос с другого сайта отклонён',403);
  const origin = req.headers.origin;
  const allowed = process.env.WEB_ORIGIN;
  if (origin && (allowed ? origin !== allowed : !['http://','https://'].some(scheme=>origin === scheme + req.headers.host)))
    fail('Запрос с другого сайта отклонён',403);
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) fail('Ожидается application/json',415);
}
