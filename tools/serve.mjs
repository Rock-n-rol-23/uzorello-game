/* Маленький статический сервер для проверки в браузере: node tools/serve.mjs <каталог> <порт> [--lan]
   Только для разработки, ничего не кэширует. По умолчанию слушает 127.0.0.1 (виден только с этого компьютера).
   С флагом --lan слушает все адреса: игру можно открыть с телефона в той же сети Wi-Fi по адресу, который сервер напечатает. */
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve, join, extname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {networkInterfaces} from 'node:os';

const here = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const lan = process.argv.includes('--lan');
const dir = resolve(here, args[0] || '.');
/* порт: сначала тот, что назначила среда запуска (PORT), затем аргумент */
const port = +process.env.PORT || +args[1] || 8767;
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.zip': 'application/zip'};

/* Пробный приёмник событий: игра шлёт сюда с ?sink=/collect. Хранит в памяти, повторы узнаёт по id. GET — показать, DELETE — очистить.
   ?fail в адресе отправки отвечает отказом: так проверяется, что очередь не теряется */
const events = new Map();
function collect(req, res) {
  const answer = (code, o) => res.writeHead(code, {'content-type': 'application/json', 'cache-control': 'no-store'}).end(JSON.stringify(o));
  if (req.method === 'GET') return answer(200, [...events.values()]);
  if (req.method === 'DELETE') { events.clear(); return answer(200, {}); }
  let body = '';
  req.on('data', d => { body += d; if (body.length > 1e6) req.destroy(); });
  req.on('end', () => {
    if (req.url.includes('fail')) return answer(503, {});
    try { for (const e of JSON.parse(body).events) events.set(e.id, e); answer(200, {n: events.size}); } catch (e) { answer(400, {}); }
  });
}

createServer(async (req, res) => {
  if (!lan && req.url.split('?')[0] === '/collect') return collect(req, res);
  /* кривой адрес (оборванный %-код) не должен ронять сервер: с --lan его может прислать любое устройство сети */
  let path;
  try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
  catch (e) { res.writeHead(400, {'content-type': 'text/plain; charset=utf-8'}).end('bad request'); return; }
  if (path.endsWith('/')) path += 'index.html';
  const file = resolve(join(dir, path));
  if (file !== dir && !file.startsWith(dir + sep)) { res.writeHead(403).end('forbidden'); return; }
  /* служебное (.git, .superpowers, .claude, файлы с точкой) наружу не отдаётся */
  if (file.slice(dir.length).split(sep).some(part => part.startsWith('.'))) { res.writeHead(404, {'content-type': 'text/plain; charset=utf-8'}).end('not found'); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, {'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store'}).end(body);
  } catch (e) {
    res.writeHead(404, {'content-type': 'text/plain; charset=utf-8'}).end('not found');
  }
}).listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`на этом компьютере: http://localhost:${port}`);
  if (lan) for (const list of Object.values(networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) console.log(`с телефона в той же сети Wi-Fi: http://${a.address}:${port}`);
});
