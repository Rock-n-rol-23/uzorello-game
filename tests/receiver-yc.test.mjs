/* Приёмник для Яндекс Облака: ядро с хранилищем в памяти, облако и пакеты не нужны. Настоящая YDB здесь не участвует. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {createReceiver, rowOf, winsOf, TEXT_COLUMNS} from '../tools/receiver/yc/core.mjs';
import {memoryStore} from '../tools/receiver/yc/memory.mjs';
import {ydbStore, SQL} from '../tools/receiver/yc/ydb.mjs';

const SITE = 'https://rock-n-rol-23.github.io', T = Date.UTC(2027, 0, 10, 12);
let num = 0;
const ev = (x = {}) => ({e: 'pair_removed', id: 'e' + ++num, u: 'p1', t: T, d: '2027-01-10', v: 'b7', g: 'v3', mode: 'main', n: 4, form: 'cross', run: 'r1', map: 3, deck: 'm3:a:cross:6:1', rules_version: '3', source: 'site', platform: 'web', left: 5, ...x});
function make(o = {}) {
  const store = memoryStore(), log = [], clock = {t: T};
  const handle = createReceiver({store, origins: [SITE], now: () => clock.t, log: (...a) => log.push(a.join(' ')), ...o});
  const raw = (body, headers = {Origin: SITE, 'Content-Type': 'text/plain'}, more = {}) => handle({httpMethod: 'POST', headers, body, isBase64Encoded: false, ...more});
  return {store, log, clock, handle, raw, post: (events, headers) => raw(JSON.stringify({events}), headers)};
}
const cors = r => Object.keys(r.headers).filter(k => k.toLowerCase().startsWith('access-control-'));
const empty = s => s.events.size + s.events_test.size + s.rate.size + s.wins.size === 0;

test('Q-03, Q-29: пакет дважды — каждое событие и каждая победа учтены один раз', async () => {
  const m = make(), pack = [ev({e: 'board_start'}), ev(), ev({e: 'board_win', ms: 63400})];
  const a = await m.post(pack), b = await m.post(pack);
  assert.equal(a.statusCode, 200); assert.deepEqual(JSON.parse(a.body), {ok: true, saved: 3, repeated: 0});
  assert.equal(b.statusCode, 200); assert.deepEqual(JSON.parse(b.body), {ok: true, saved: 0, repeated: 3});
  assert.equal(m.store.events.size, 3); assert.deepEqual([...m.store.wins], [['m3:a:cross:6:1|cross|3|60', 1]]);
  const more = ev(); await m.post([...pack, more, more]); assert.equal(m.store.events.size, 4);
});
test('Q-29: две доставки одновременно не задваивают', async () => {
  const m = make(), pack = [ev(), ev({e: 'board_win', ms: 1000})];
  const all = await Promise.all([m.post(pack), m.post(pack), m.post(pack)]);
  assert.deepEqual(all.map(r => r.statusCode), [200, 200, 200]); assert.equal(m.store.events.size, 2); assert.deepEqual([...m.store.wins.values()], [1]);
});
test('SV-05: 31-й запрос за минуту — 429, другой игрок проходит, через минуту снова можно', async () => {
  const m = make();
  for (let i = 0; i < 30; i++) { m.clock.t = T + i * 1000; assert.equal((await m.post([ev()])).statusCode, 200); }
  const r = await m.post([ev()]);
  assert.equal(r.statusCode, 429); assert.equal(r.headers['retry-after'], '31'); assert.equal(r.headers['access-control-allow-origin'], SITE);
  assert.equal(m.store.events.size, 30);
  assert.equal((await m.post([ev({u: 'p2'})])).statusCode, 200);
  assert.equal((await m.post([ev({u: 'p3'}), ev()])).statusCode, 429); assert.equal(m.store.rate.has('p3'), false);
  /* минута скользит: на границе календарной минуты лимит не обнуляется */
  m.clock.t = T + 59999; assert.equal((await m.post([ev()])).statusCode, 429);
  m.clock.t = T + 60000; assert.equal((await m.post([ev()])).statusCode, 200);
  assert.equal((await m.post([ev()])).statusCode, 429);
});
test('SV-08: неизвестный источник не получает разрешающих заголовков и ничего не пишет', async () => {
  const m = make();
  for (const Origin of ['https://evil.example', 'null', SITE + '.evil.example', SITE.replace('https', 'http'), '']) {
    const r = await m.post([ev()], {Origin}); assert.equal(r.statusCode, 403); assert.deepEqual(cors(r), []);
    assert.deepEqual(cors(await m.handle({httpMethod: 'OPTIONS', headers: {Origin}})), []);
  }
  assert.ok(empty(m.store));
  const o = await m.handle({httpMethod: 'OPTIONS', headers: {origin: SITE}});
  assert.equal(o.statusCode, 204); assert.equal(o.headers['access-control-allow-origin'], SITE); assert.equal(o.headers.vary, 'Origin');
  const curl = await m.post([ev()], {}); assert.equal(curl.statusCode, 200); assert.deepEqual(cors(curl), []);
  assert.equal((await m.handle({httpMethod: 'GET', headers: {}})).statusCode, 405);
});
test('SV-08: чужой формат, большой пакет, событие без обязательных полей — 400 и пустая база', async () => {
  const m = make(), good = ev(), without = k => { const e = ev(); delete e[k]; return e; };
  for (const body of ['', 'привет', '[]', 'null', '5', '{}', '{"events":{}}', '{"events":[]}', undefined]) assert.equal((await m.raw(body)).statusCode, 400, String(body));
  for (const k of ['e', 'id', 'u', 't']) assert.equal((await m.post([good, without(k)])).statusCode, 400, k);
  for (const x of [{id: 5}, {id: ''}, {id: 'x'.repeat(65)}, {u: 'a@b.ru'}, {e: '<b>'}, {t: '1'}, {t: -1}, {t: 1e300}]) assert.equal((await m.post([ev(x)])).statusCode, 400, JSON.stringify(x));
  for (const x of [null, 5, 'x', []]) assert.equal((await m.post([good, x])).statusCode, 400);
  assert.equal((await m.post(Array.from({length: 101}, () => ev()))).statusCode, 400);
  assert.equal((await m.post([ev({big: 'я'.repeat(200000)})])).statusCode, 400);
  assert.equal((await m.raw('/w==', undefined, {isBase64Encoded: true})).statusCode, 400);
  assert.ok(empty(m.store));
  assert.equal((await m.post(Array.from({length: 100}, () => ev()))).statusCode, 200); assert.equal(m.store.events.size, 100);
});
test('тело в base64 (так облако может передать text/plain) читается', async () => {
  const m = make(), e = ev({at: 'печать'});
  assert.equal((await m.raw(Buffer.from(JSON.stringify({events: [e]})).toString('base64'), undefined, {isBase64Encoded: true})).statusCode, 200);
  assert.deepEqual(JSON.parse(m.store.events.get(e.id).extra), {left: 5, at: 'печать'});
});
test('SV-01: тестовые события и сборка dev — в отдельной таблице и вне гистограммы', async () => {
  const m = make(), a = ev({source: 'test', e: 'board_win', ms: 5000}), b = ev({v: 'dev', e: 'board_win', ms: 5000}), c = ev();
  await m.post([a, b, c]); await m.post([a, b, c]);
  assert.deepEqual([...m.store.events_test.keys()], [a.id, b.id]); assert.deepEqual([...m.store.events.keys()], [c.id]); assert.equal(m.store.wins.size, 0);
});
test('SV-02: сбой записи и молчащая база — 503, следующая доставка записывает всё', async () => {
  const m = make(), pack = [ev(), ev({e: 'board_win', ms: 9000})];
  m.store.fail = new Error('нет связи');
  const r = await m.post(pack); assert.equal(r.statusCode, 503); assert.equal(r.headers['access-control-allow-origin'], SITE); assert.ok(empty(m.store));
  assert.equal(m.log.length, 1); assert.doesNotMatch(m.log[0], /p1|pair_removed/);
  m.store.fail = null; assert.equal(JSON.parse((await m.post(pack)).body).saved, 2);
  let signal; const hung = make({timeout: 30, store: {transaction: (f, o) => { signal = o.signal; return new Promise(() => {}); }}});
  assert.equal((await hung.post([ev()])).statusCode, 503); assert.equal(signal.aborted, true);
});
test('SV-07: опасные, слишком длинные и глубокие поля отброшены, обычные остались', async () => {
  const m = make(), bad = {name: 'Иван', userName: 'Иван', user_name: 'Иван', email: 'x', phone: '1', purchase_token: 'q', accessToken: 'q', receipt: 'q', cardNumber: '1', ip: '1.2.3.4', user_agent: 'x', 'странный ключ': 1,
    a1: 'ivan@mail.ru', a2: 'eyJhbGciOi.eyJzdWIi.x', a3: '4111 1111 1111 1111', a4: '+7 900 123-45-67', a5: 'x'.repeat(201), a6: '\ud800', a7: Array(21).fill(1), a8: [[1]], a9: Object.fromEntries(Array.from({length: 11}, (_, i) => ['k' + i, 1]))};
  const e = ev({...bad, kind: 'mark:имя', ok: true, none: null, list: [1, 2], nest: {a: 1, deep: {b: 2}, token: 'q', s: 'да'}, deck: 'd'.repeat(121), form: {a: 1}, variant: 'ivan@mail.ru'});
  await m.raw(JSON.stringify({events: [e]}), {Origin: SITE, 'User-Agent': 'Секретный браузер', 'X-Forwarded-For': '88.99.1.1'}, {requestContext: {identity: {sourceIp: '88.99.1.1', userAgent: 'Секретный браузер'}}});
  const row = m.store.events.get(e.id);
  assert.deepEqual(JSON.parse(row.extra), {left: 5, kind: 'mark:имя', ok: true, none: null, list: [1, 2], nest: {a: 1, s: 'да'}});
  assert.deepEqual([row.deck, row.form, row.variant, row.n, row.map], [null, null, null, '4', '3']);
  assert.doesNotMatch(JSON.stringify([...m.store.events, ...m.store.rate]), /88\.99|Секретный/);
  const big = rowOf(ev(Object.fromEntries(Array.from({length: 60}, (_, i) => ['f' + i, 'я'.repeat(100)]))));
  assert.ok(Buffer.byteLength(big.extra) <= 4100); JSON.parse(big.extra);
  assert.equal(rowOf(JSON.parse('{"e":"x","id":"1","u":"u","t":1,"__proto__":{"z":1},"inf":1e999}')).extra, '{}');
});
test('поля нынешней игры и ТЗ проходят без потерь', () => {
  const x = {clean: true, ms: 1, pairs: 36, shelf: 2, shuffles: 0, slot: 1, hints: 0, undos: 1, tries: 1, score: 5, stars: 3, sec: 9, norm: 8, series: 4, most: 5, pace: 1.5, lang: 'ru', w: 390, h: 844, ch: 1, size: 72, part: 1, of: 2, kind: 'path', remaining: 2, steps_rewound: 3, at: 'ход', by: 'auto', why: 'side', first: true};
  assert.deepEqual(JSON.parse(rowOf(ev(x)).extra), {left: 5, ...x});
});
test('дата: неверная заменяется датой UTC из t', () => {
  assert.equal(rowOf(ev({d: '2027-02-30'})).d, '2027-01-10'); assert.equal(rowOf(ev({d: undefined})).d, '2027-01-10'); assert.equal(rowOf(ev({d: '2027-01-11'})).d, '2027-01-11');
});
test('SV-06: корзины по 5 секунд отдельно по раздаче, форме и правилам; агрегат не зависит от сырых событий', async () => {
  const w = x => rowOf(ev({e: 'board_win', ...x}));
  assert.deepEqual(winsOf([w({ms: 0}), w({ms: 4999}), w({ms: 5000}), w({sec: 12}), w({ms: 9e9}), w({}), w({ms: 1, form: 'boat'}), w({ms: 1, rules_version: '4'}), rowOf(ev({ms: 1}))]).map(r => [r.form, r.rules_version, r.sec_from, r.wins]),
    [['cross', '3', 0, 2], ['cross', '3', 5, 1], ['cross', '3', 10, 1], ['cross', '3', 3600, 1], ['boat', '3', 0, 1], ['cross', '4', 0, 1]]);
  const m = make(); await m.post([ev({e: 'board_win', ms: 7000})]); m.store.events.clear(); await m.post([ev({e: 'board_win', ms: 8000})]);
  assert.deepEqual([...m.store.wins.values()], [2]);
});
test('настоящий HTTP: запрос в том виде, в каком его шлёт игра', async () => {
  const m = make(), srv = createServer((q, s) => { let b = ''; q.on('data', d => { b += d; }); q.on('end', async () => { const r = await m.handle({httpMethod: q.method, headers: q.headers, body: b}); s.writeHead(r.statusCode, r.headers).end(r.body); }); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  try {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/events`, {method: 'POST', body: JSON.stringify({events: [ev()]}), headers: {'content-type': 'text/plain', origin: SITE}, keepalive: true, credentials: 'omit'});
    assert.equal(r.ok, true); assert.equal(m.store.events.size, 1);
  } finally { srv.close(); }
});
test('слой YDB: вся запись в одной транзакции, значения уходят параметрами, столбцы совпадают со схемой', async () => {
  class V { constructor(...a) { this.a = a; } }
  const kinds = {Utf8: V, Utf8Type: V, Timestamp: V, Optional: V, List: V, Struct: V, Int64: V, Uint32: V, Uint64: V}, calls = [];
  let tx = 0; const old = ev();
  const client = {retryTransaction: async (o, f) => { tx++; assert.equal(o.isolation, 'serializableReadWrite'); return f({execute: async (q, p) => { calls.push(q); for (const k of Object.keys(p)) assert.ok(q.includes('DECLARE $' + k + ' ')); return {resultSets: q.includes('SELECT id FROM events ') ? [{rows: [{id: old.id}]}] : []}; }}); }};
  const m = make({store: ydbStore(client, kinds)}), r = await m.post([old, ev({e: 'board_win', ms: 1, run: 'x\'; DROP TABLE events; --'}), ev({v: 'dev'})]);
  assert.deepEqual(JSON.parse(r.body), {ok: true, saved: 2, repeated: 1}); assert.equal(tx, 1);
  assert.deepEqual(calls, [SQL.hits, SQL.known('events'), SQL.insert('events'), SQL.addWins, SQL.known('events_test'), SQL.insert('events_test'), SQL.setHits]);
  assert.ok(!calls.some(q => q.includes('DROP')));
  const schema = readFileSync(new URL('../tools/receiver/yc/schema.yql', import.meta.url), 'utf8');
  for (const t of ['events', 'events_test']) { const body = schema.match(new RegExp(`CREATE TABLE ${t} \\(([\\s\\S]*?)\\) WITH`))[1]; for (const c of ['id', 'e', 'u', 't', 'd', 'extra', 'received_at', ...TEXT_COLUMNS]) assert.match(body, new RegExp(`(^|[\\s,])${c} (Utf8|Int64|Json|Timestamp)`), t + '.' + c); }
});
