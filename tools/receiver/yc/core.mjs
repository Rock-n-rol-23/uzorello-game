/* Приёмник событий «Узорелло»: вся логика без облака и без зависимостей. Как развернуть: docs/server.md.
   Хранилище подменяется: в облаке ydb.mjs, в тестах memory.mjs. От него нужно одно:
     store.transaction(fn, {signal}) — выполнить fn(tx) целиком или никак и вернуть её результат только после подтверждённой записи.
     fn может быть вызвана повторно, поэтому вне tx она ничего не меняет.
   tx: hits(us) → Map(u → [мс]);  setHits(Map, now);  known(table, ids) → Set;  insert(table, rows, now);  addWins(rows). */

export const LIMITS = {
  events: 100,            /* событий в пакете */
  bytes: 256 * 1024,      /* тело запроса */
  core: 120,              /* длина общего поля */
  text: 200,              /* длина строки в дополнительном поле */
  fields: 40,             /* дополнительных полей у события */
  extra: 4096,            /* байт на все дополнительные поля */
  keys: 10, items: 20,    /* размер вложенного объекта и списка */
};
/* общие поля лежат отдельными столбцами, остальное — в столбце extra */
export const TEXT_COLUMNS = ['v', 'g', 'mode', 'n', 'form', 'run', 'map', 'deck', 'experiment_id', 'variant', 'rules_version', 'source', 'platform'];
const CORE = new Set(['e', 'id', 'u', 't', 'd', ...TEXT_COLUMNS]);

const ID = /^[\w.:-]{1,64}$/, NAME = /^[a-z][\w.:-]{0,63}$/i, KEY = /^[a-z]\w{0,39}$/i, DAY = /^\d{4}-\d\d-\d\d$/;
const LAST = Date.UTC(2100, 0, 1);

/* SV-07. Поле с таким словом в названии не сохраняется: userName, purchase_token, card_number, ip */
const BAD_WORDS = new Set(['name', 'username', 'firstname', 'lastname', 'fullname', 'surname', 'nick', 'nickname', 'fio', 'email', 'mail', 'phone', 'tel', 'address', 'addr', 'ip', 'ua', 'useragent',
  'token', 'jwt', 'secret', 'password', 'passwd', 'pwd', 'auth', 'authorization', 'cookie', 'credential', 'credentials', 'apikey',
  'receipt', 'cheque', 'invoice', 'payment', 'card', 'cardnumber', 'pan', 'cvv', 'cvc', 'iban', 'account', 'passport', 'inn', 'snils', 'signature']);
const words = k => k.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[\s_]+/);
const badKey = k => !KEY.test(k) || words(k).some(w => BAD_WORDS.has(w)) || BAD_WORDS.has(words(k).join(''));
function luhn(s) {
  const d = s.replace(/[ -]/g, '');
  if (!/^\d{13,19}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) { let x = +d[d.length - 1 - i]; if (i % 2 && (x *= 2) > 9) x -= 9; sum += x; }
  return sum % 10 === 0;
}
/* почта, токен, телефон, номер карты в значении */
const badText = s => /[^\s@]@[^\s@]+\.[^\s@]/.test(s) || /\beyJ[\w-]+\.[\w-]+/.test(s) || /\bbearer\s/i.test(s) || /^\+\d[\d ()-]{9,18}$/.test(s) || luhn(s);

const text = (s, max) => s.length <= max && s.isWellFormed() && !badText(s);
const scalar = v => v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && text(v, LIMITS.text));
/* значение дополнительного поля или undefined, если его нельзя хранить */
function clean(v) {
  if (scalar(v)) return v;
  if (Array.isArray(v)) return v.length <= LIMITS.items && v.every(scalar) ? v : undefined;
  if (!v || typeof v !== 'object') return undefined;
  const keys = Object.keys(v);
  if (keys.length > LIMITS.keys) return undefined;
  return Object.fromEntries(keys.filter(k => !badKey(k) && scalar(v[k])).map(k => [k, v[k]]));
}
const dayOf = (d, t) => typeof d === 'string' && DAY.test(d) && new Date(d + 'T00:00:00Z').toJSON()?.startsWith(d) ? d : new Date(t).toJSON().slice(0, 10);

/* событие → строка таблицы; null — обязательных полей нет или они чужого вида */
export function rowOf(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
  if (typeof e.e !== 'string' || !NAME.test(e.e) || typeof e.id !== 'string' || !ID.test(e.id) || typeof e.u !== 'string' || !ID.test(e.u)) return null;
  if (!Number.isFinite(e.t) || e.t <= 0 || e.t >= LAST) return null;
  const t = Math.floor(e.t), row = { id: e.id, e: e.e, u: e.u, t, d: dayOf(e.d, t) };
  for (const k of TEXT_COLUMNS) row[k] = (typeof e[k] === 'string' && text(e[k], LIMITS.core)) || Number.isFinite(e[k]) ? String(e[k]) : null;
  const extra = {};
  let size = 2, count = 0;
  for (const k of Object.keys(e)) {
    if (CORE.has(k) || badKey(k)) continue;
    const v = clean(e[k]);
    if (v === undefined) continue;
    const add = Buffer.byteLength(JSON.stringify({ [k]: v }));
    if (count >= LIMITS.fields || size + add > LIMITS.extra) continue;
    extra[k] = v; size += add; count++;
  }
  row.extra = JSON.stringify(extra);
  return row;
}
export const isTest = r => r.source === 'test' || r.v === 'dev';

/* SV-06: победы по корзинам в 5 секунд. Всё дольше часа — в корзине 3600 */
export function winsOf(rows) {
  const sum = new Map();
  for (const r of rows) {
    if (r.e !== 'board_win') continue;
    const x = JSON.parse(r.extra), ms = typeof x.ms === 'number' ? x.ms : typeof x.sec === 'number' ? x.sec * 1000 : -1;
    if (ms < 0) continue;
    const key = [r.deck ?? '', r.form ?? '', r.rules_version ?? ''], sec = Math.min(3600, Math.floor(ms / 5000) * 5), id = JSON.stringify([...key, sec]);
    const was = sum.get(id);
    if (was) was.wins++; else sum.set(id, { deck: key[0], form: key[1], rules_version: key[2], sec_from: sec, wins: 1 });
  }
  return [...sum.values()];
}

/* тело запроса как объект; строка — причина отказа */
export function bodyOf(event) {
  let raw = event.body;
  if (typeof raw !== 'string' || !raw) return 'пустое тело';
  if (raw.length > LIMITS.bytes * 1.4) return 'пакет слишком большой';
  try {
    if (event.isBase64Encoded) raw = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(raw, 'base64'));
    if (Buffer.byteLength(raw) > LIMITS.bytes) return 'пакет слишком большой';
    return { json: JSON.parse(raw) };
  } catch (e) { return 'это не JSON'; }
}
/* разбор пакета событий; строка — причина отказа */
export function parse(event) {
  const body = bodyOf(event);
  if (typeof body === 'string') return body;
  try {
    const list = body.json?.events;
    if (!Array.isArray(list) || !list.length) return 'нужен непустой список events';
    if (list.length > LIMITS.events) return 'в пакете больше ' + LIMITS.events + ' событий';
    const rows = new Map();
    for (const [i, e] of list.entries()) {
      const r = rowOf(e);
      if (!r) return 'событие ' + i + ': нет или неверны e, id, u, t';
      if (!rows.has(r.id)) rows.set(r.id, r);
    }
    return [...rows.values()];
  } catch (e) { return 'это не JSON'; }
}

const WINDOW = 60000;
/* SV-05: скользящая минута. hits — Map(u → [мс]) из базы. Ответ: { wait: секунд } или { next: Map для записи } */
export function limit(hits, us, at, perMinute) {
  const next = new Map();
  for (const u of us) {
    const recent = (hits.get(u) || []).filter(x => x > at - WINDOW);
    if (recent.length >= perMinute) return { wait: Math.max(1, Math.ceil((recent[0] + WINDOW - at) / 1000)) };
    next.set(u, [...recent, at]);
  }
  return { next };
}
/* Какой маршрут просят: ?do=start (адрес функции без путей) или последний кусок пути (/start за API-шлюзом). Без него — приём событий */
export function routeOf(event, names) {
  const q = event.queryStringParameters || {}, path = String(event.path || event.url || '').split('?')[0].split('/').filter(Boolean).pop() || '';
  return typeof q.do === 'string' && q.do ? q.do : names.includes(path) ? path : 'events';
}

export function createReceiver({ store, origins = [], perMinute = 30, timeout = 8000, now = Date.now, log = console.error, rating = null }) {
  const allowed = new Set(origins);

  async function save(rows, signal) {
    const at = now(), us = [...new Set(rows.map(r => r.u))].sort();
    return store.transaction(async tx => {
      /* SV-05: отказ ничего не пишет, поэтому не продлевает сам себя */
      const { wait, next } = limit(await tx.hits(us), us, at, perMinute);
      if (wait) return { wait };
      let saved = 0;
      for (const [table, part] of [['events', rows.filter(r => !isTest(r))], ['events_test', rows.filter(isTest)]]) {
        if (!part.length) continue;
        const known = await tx.known(table, part.map(r => r.id)), fresh = part.filter(r => !known.has(r.id));
        if (!fresh.length) continue;
        await tx.insert(table, fresh, at);
        saved += fresh.length;
        const wins = table === 'events' ? winsOf(fresh) : [];
        if (wins.length) await tx.addWins(wins);
      }
      await tx.setHits(next, at);
      return { saved };
    }, { signal });
  }

  return async function handle(event) {
    const head = {};
    for (const [k, v] of Object.entries(event.headers || {})) head[k.toLowerCase()] = v;
    const origin = head.origin, known = origin !== undefined && allowed.has(origin);
    const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', vary: 'Origin' };
    if (known) { headers['access-control-allow-origin'] = origin; headers['access-control-expose-headers'] = 'Retry-After'; }
    const answer = (statusCode, o, more) => ({ statusCode, headers: { ...headers, ...more }, body: o ? JSON.stringify(o) : '' });

    /* страница с чужого адреса не получает разрешения и ничего не записывает; POST без Origin (curl) проходит */
    if (origin !== undefined && !known) return answer(403, { error: 'источник не разрешён' });
    const names = rating ? Object.keys(rating.routes) : [], route = routeOf(event, names), rate = rating && names.includes(route) ? rating.routes[route] : null;
    const methods = rating ? 'GET, POST, OPTIONS' : 'POST, OPTIONS';
    if (event.httpMethod === 'OPTIONS') return answer(204, null, known ? { 'access-control-allow-methods': methods, 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } : {});
    if (route !== 'events' && !rate) return answer(404, { error: 'нет такого маршрута' });
    const need = rate ? rate.method : 'POST';
    /* GET браузер шлёт и с чужой страницы (картинка, ссылка) без Origin: чтение таблицы — только с разрешённого источника.
       Игра обращается через fetch с другого адреса и Origin ставит всегда */
    if (rate && need === 'GET' && event.httpMethod === 'GET' && !known) return answer(403, { error: 'источник не разрешён' });
    if (event.httpMethod !== need) return answer(405, { error: 'нужен ' + need }, { allow: need + ', OPTIONS' });
    let rows = null, input = null;
    if (rate && need === 'GET') input = event.queryStringParameters || {};
    else if (rate) { const b = bodyOf(event); if (typeof b === 'string') return answer(400, { error: b }); input = b.json; }
    else { rows = parse(event); if (typeof rows === 'string') return answer(400, { error: rows }); }

    const stop = new AbortController();
    let timer;
    try {
      /* база молчит — ответить раньше, чем игра оборвёт запрос (15 с) */
      const late = new Promise((_, no) => { timer = setTimeout(() => { const e = new Error('база не ответила за ' + timeout + ' мс'); no(e); stop.abort(e); }, timeout); });
      if (rate) { const r = await Promise.race([rate.run(input, stop.signal), late]); return answer(r.status, r.json, r.headers); }
      const { saved, wait } = await Promise.race([save(rows, stop.signal), late]);
      if (wait) return answer(429, { error: 'слишком часто' }, { 'retry-after': String(wait) });
      return answer(200, { ok: true, saved, repeated: rows.length - saved });
    } catch (e) {
      /* в журнал идёт только сама ошибка: ни тела запроса, ни адреса игрока */
      log('запись не удалась:', e?.name, e?.code ?? '', String(e?.message).slice(0, 300));
      return answer(503, { error: 'не записано, повторите позже' }, { 'retry-after': '30' });
    } finally { clearTimeout(timer); }
  };
}
