/* Локальный сервер рейтинга и событий для проверки игры: то же ядро, что в облаке, база в памяти (пропадает с остановкой).
     node tools/receiver/local.mjs 8790
   Игра: http://localhost:8780/?rate=http://localhost:8790/  (и ?sink=http://localhost:8790/ для событий).
   Разрешены страницы с http://localhost:* и http://127.0.0.1:*.
   Только здесь есть служебный адрес POST /_test — подложить чужие результаты и сдвинуть часы. В облачную функцию (yc/index.js) он не входит.
   Его принимают только со страницы localhost или без Origin с этого же компьютера. Память экземпляра (верх таблицы на 30 с) здесь выключена:
   подложенные строки видны сразу.
     {"reset": true}                                                     очистить базу и часы
     {"clock": 60000}                                                    сдвинуть часы сервера вперёд на столько мс
     {"seedDay": {"d": "2026-12-25", "count": 30, "from": 90000, "step": 1000, "score": 200}}
     {"seedLevel": {"n": 7, "deal": "m3:…", "form": "base", "rules": 4, "map": 3, "count": 30, "from": 90000, "step": 1000}} */
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {createReceiver} from './yc/core.mjs';
import {createRating, rkOf, slotOf} from './yc/rating.mjs';
import {memoryStore} from './yc/memory.mjs';
import {pureLoader} from './yc/pures.mjs';

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export function localServer({perMinute = 600, log = () => {}, cacheMs = 0} = {}) {
  const store = memoryStore(), clock = {add: 0}, now = () => Date.now() + clock.add, pures = pureLoader(), handlers = new Map();
  const handlerFor = origin => {
    const key = origin && LOCAL.test(origin) ? origin : '';
    if (!handlers.has(key)) handlers.set(key, createReceiver({store, origins: key ? [key] : [], perMinute, now, log, rating: createRating({store, pures, perMinute, now, cacheMs})}));
    return handlers.get(key);
  };
  function service(o) {
    if (o.reset) { for (const t of ['events', 'events_test', 'rate', 'wins', 'decisions', 'attempts', 'days', 'levels', 'daySlots', 'levelSlots', 'dayLogs']) store[t].clear(); clock.add = 0; }
    if (Number.isFinite(o.clock)) clock.add += o.clock;
    const d = o.seedDay, l = o.seedLevel;
    if (d) for (let i = 0; i < d.count; i++) { const time = (d.from ?? 90000) + i * (d.step ?? 1000), score = d.score ?? 200; store.seedDay({d: d.d, u: 'seed-' + i, alias: i % 3 ? [i % 12, (i * 5) % 12, 1 + i % 99].join('.') : '', time, score, rk: rkOf(time, score), slot: slotOf(time), attempt: 'seed', at: now()}); }
    if (l) { const k = [l.n, l.deal, l.form, l.rules, l.map].join('|'); for (let i = 0; i < l.count; i++) { const time = (l.from ?? 90000) + i * (l.step ?? 1000); store.seedLevel({k, u: 'seed-' + i, time, slot: slotOf(time), score: l.score ?? 200, at: now()}); } }
    return {ok: true, now: now(), days: store.days.size, levels: store.levels.size};
  }
  const server = createServer((q, s) => {
    let body = '';
    q.on('data', c => { body += c; if (body.length > 1e6) q.destroy(); });
    q.on('end', async () => {
      const url = new URL(q.url, 'http://localhost'), origin = q.headers.origin;
      try {
        if (url.pathname === '/_test') {
          const head = {'content-type': 'application/json; charset=utf-8', ...(origin && LOCAL.test(origin) ? {'access-control-allow-origin': origin} : {})};
          /* служебный адрес меняет базу: только со страницы localhost или без Origin с этого же компьютера */
          const near = /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(q.socket.remoteAddress || '');
          if (origin ? !LOCAL.test(origin) : !near) return s.writeHead(403, head).end(JSON.stringify({error: 'источник не разрешён'}));
          if (q.method !== 'POST') return s.writeHead(q.method === 'OPTIONS' ? 204 : 405, head).end();
          return s.writeHead(200, head).end(JSON.stringify(service(JSON.parse(body || '{}'))));
        }
        const r = await handlerFor(origin)({httpMethod: q.method, headers: q.headers, body, path: url.pathname, queryStringParameters: Object.fromEntries(url.searchParams)});
        s.writeHead(r.statusCode, r.headers).end(r.body);
      } catch (e) { s.writeHead(500, {'content-type': 'application/json; charset=utf-8'}).end(JSON.stringify({error: String(e && e.message)})); }
    });
  });
  return {server, store, clock, service};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2]) || 8790, {server} = localServer({log: (...a) => console.error(...a)});
  server.listen(port, '127.0.0.1', () => console.log('рейтинг и события: http://localhost:' + port + '/  (база в памяти; служебный адрес /_test)'));
}
