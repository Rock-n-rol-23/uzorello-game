/* Рейтинг (ТЗ 3.2, §7–8; Q-13, Q-14, Q-15, Q-48): ядро с хранилищем в памяти, облако не участвует.
   Журналы партий строит настоящий решатель игры, сервер проверяет их своей копией правил. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PURE as P} from './pure.mjs';
import {createReceiver} from '../tools/receiver/yc/core.mjs';
import {createRating, verify, aliasOf, RATE, rkOf, slotOf, EDGE} from '../tools/receiver/yc/rating.mjs';
import {memoryStore} from '../tools/receiver/yc/memory.mjs';
import {pureLoader} from '../tools/receiver/yc/pures.mjs';
import {ydbStore, SQL} from '../tools/receiver/yc/ydb.mjs';
import {cut, keyOf, moduleText, readRegistry, DIR} from '../tools/receiver/build-pure.mjs';
import {localServer} from '../tools/receiver/local.mjs';

const SITE = 'https://rock-n-rol-23.github.io', D = '2027-01-12', T = Date.UTC(2027, 0, 12, 10), PV = keyOf(P), SEC = 1000;
const ORDER = P.orderDeal(D);

function make(o = {}) {
  const store = memoryStore(), clock = {t: T}, now = () => clock.t;
  let ids = 0;
  const rating = createRating({store, pures: pureLoader(), now, newId: () => 'att-' + ++ids, ...o});
  const handle = createReceiver({store, origins: [SITE], now, log: () => {}, rating, ...o});
  const call = async (method, route, x, headers = {Origin: SITE, 'Content-Type': 'text/plain'}) => {
    const r = await handle(method === 'GET' ? {httpMethod: 'GET', headers, queryStringParameters: {do: route, ...x}} : {httpMethod: method, headers, queryStringParameters: {do: route}, body: typeof x === 'string' ? x : JSON.stringify(x)});
    return {code: r.statusCode, headers: r.headers, raw: r.body, ...(r.body ? JSON.parse(r.body) : {})};
  };
  return {store, clock, handle, call, post: (route, body, h) => call('POST', route, body, h), get: (route, q, h) => call('GET', route, q, h)};
}
/* журнал по ходам решателя: ход каждые step мс; возвращает журнал, конечное положение и время последнего хода */
function play(state, {step = 3 * SEC, from = 0} = {}) {
  const sol = P.solve(state, 20000), log = [];
  assert.ok(sol && sol.moves.length, 'решатель разбирает расклад');
  let s = state, ms = from;
  for (const m of sol.moves) { ms += step; if (m.t === 'pair') { log.push(['p', ms, m.a, m.b]); s = P.pair(s, m.a, m.b); } else { log.push(['s', ms, m.a]); s = P.shelve(s, m.a); } }
  assert.ok(P.cleared(s));
  return {log, s, ms};
}
/* тело результата заказа дня: игра шла time мс по своим часам */
let uniq = 0;
const seedL = (m, k, u, time) => m.store.seedLevel({k, u, time, slot: slotOf(time), score: 100, at: T});
const seedD = (m, u, time, score = 200) => m.store.seedDay({d: D, u, alias: '', time, score, rk: rkOf(time, score), slot: slotOf(time), attempt: 's', at: T});
function dailyBody(u, attempt, x = {}) {
  const g = play(P.start(ORDER.deal, 2), {step: x.step}), time = x.time ?? g.ms;
  /* у каждого игрока своя партия: первый ход на несколько мс раньше. Одинаковый до миллисекунды журнал сервер считает копией */
  if (!x.same && g.log[0][1] > 1) g.log[0][1] -= 1 + uniq++ % Math.min(g.log[0][1] - 1, 900);
  const sc = P.score({rv: P.RULES_V, easy: false, r: 0, n: 0, pairs: 12, ser: g.s.ser, h: 0, s: g.s.shelved, f: 0, ms: time, cls: 0});
  return {u, alias: x.alias ?? [1, 2, 7], build: 'b1', pv: PV, rules: P.RULES_V, mode: 'daily', d: D, deal: ORDER.deck, form: 'base', attempt, time, score: sc.total, stars: sc.stars, log: g.log};
}
const startBody = (u, x = {}) => ({u, d: D, deal: ORDER.deck, form: 'base', pv: PV, rules: P.RULES_V, build: 'b1', ...x});
/* игрок честно проходит заказ: старт, игра took мс по часам сервера, финиш */
async function win(m, u, took = 60 * SEC, x = {}) {
  const st = await m.post('start', startBody(u));
  assert.equal(st.ok, true, JSON.stringify(st));
  m.clock.t += took;
  return m.post('result', dailyBody(u, st.attempt, {step: Math.floor(Math.min(took, x.game ?? took) / 13), ...x}));
}
/* столько чужих результатов, все медленнее 60 с */
async function crowd(m, n, took = i => (90 + i) * SEC, from = 0) { for (let i = from; i < from + n; i++) { const t = m.clock.t, r = await win(m, 'other-' + i, took(i)); assert.equal(r.status, 'accepted', JSON.stringify(r)); m.clock.t = t; } }
const levelDeal = (n, form, fx = false) => { const list = P.dealParts(n, form, {ver: P.MAP_V, pool: P.poolAt(n), fx}); return {list, deal: list.map(p => p.deck).join('+'), map: P.verOf(list[0].deck)}; };
function levelBody(u, n, form, x = {}) {
  const {list, deal, map} = levelDeal(n, form, !!x.fx), cap = P.mapLevel(n, map).cap[0], log = [];
  let ms = 0, ser = 0, shelved = 0, pairs = 0;
  list.forEach((part, i) => { if (i) log.push(['n', ms]); const g = play(P.startPart(part, cap), {step: x.step ?? 2 * SEC, from: ms}); log.push(...g.log); ms = g.ms; ser += g.s.ser; shelved += g.s.shelved; pairs += g.s.tiles.length / 2; });
  const L = P.mapLevel(n, map), time = x.time ?? ms, sc = P.score({rv: P.RULES_V, easy: false, r: 0, n, pairs, ser, h: 0, s: shelved, f: 0, ms: time, cls: L.hard ? L.cls : 0});
  return {u, alias: [0, 0, 1], build: 'b1', pv: PV, rules: P.RULES_V, mode: 'level', n, deal, form, map, attempt: x.attempt ?? 'g-' + u + '-' + n + '-' + time, time, score: sc.total, stars: sc.stars, log};
}

test('SV-03, SV-04: честная партия от решателя принята; повтор с тем же номером попытки возвращает прежнее решение', async () => {
  const m = make(), st = await m.post('start', startBody('p1'));
  assert.equal(st.code, 200); assert.equal(st.attempt, 'att-1'); assert.equal(st.t0, T); assert.equal(st.d, D);
  m.clock.t += 65 * SEC;
  const body = dailyBody('p1', st.attempt, {step: 5 * SEC}), a = await m.post('result', body);
  assert.equal(a.code, 200); assert.equal(a.status, 'accepted'); assert.equal(a.time, 65 * SEC, 'время считает сервер');
  assert.equal(m.store.days.size, 1); assert.equal(m.store.attempts.get(D + '|p1|att-1').state, 'done');
  m.clock.t += 30 * SEC;
  const b = await m.post('result', {...body, score: body.score + 5, log: [['p', 1, 0, 1]]});
  assert.equal(b.status, 'accepted'); assert.equal(b.time, 65 * SEC); assert.equal(b.again, true, 'повтор не проверяется заново');
  assert.equal(m.store.days.size, 1); assert.equal(m.store.decisions.size, 1);
});

test('§8: одна незавершённая попытка на игрока и дату; «Заново» закрывает прежнюю; чужая и закрытая попытки в зачёт не идут', async () => {
  const m = make(), a = await m.post('start', startBody('p1'));
  m.clock.t += 5 * SEC;
  const same = await m.post('start', startBody('p1'));
  assert.equal(same.attempt, a.attempt); assert.equal(same.t0, a.t0, 'повторный старт не сдвигает время');
  const b = await m.post('start', startBody('p1', {restart: true}));
  assert.notEqual(b.attempt, a.attempt); assert.equal(b.t0, T + 5 * SEC); assert.equal(m.store.attempts.get(D + '|p1|' + a.attempt).state, 'closed');
  m.clock.t += 60 * SEC;
  const old = await m.post('result', dailyBody('p1', a.attempt));
  assert.equal(old.status, 'rejected'); assert.equal(old.reason, 'closed');
  const thief = await m.post('result', dailyBody('p2', b.attempt));
  assert.equal(thief.status, 'rejected'); assert.equal(thief.reason, 'attempt', 'номер попытки другого игрока не подходит');
  assert.equal(m.store.days.size, 0);
  const mine = await m.post('result', dailyBody('p1', b.attempt));
  assert.equal(mine.status, 'accepted'); assert.equal(mine.time, 60 * SEC);
  const next = await m.post('start', startBody('p1'));
  assert.equal(next.ok, true); assert.equal(next.placed, true, 'место уже определено, попытка — для личного рекорда');
  /* отказы старта: не та дата, чужая раздача, неизвестная версия правил */
  assert.deepEqual([(await m.post('start', startBody('p3', {d: '2027-01-11'}))).reason, (await m.post('start', startBody('p3', {deal: 'order:1:1:s1:r4:2027-01-12:9'}))).reason, (await m.post('start', startBody('p3', {pv: 'r9g9m9o9a9'}))).reason], ['date', 'deal', 'version']);
  assert.equal((await m.post('start', {u: 'p3'})).code, 400);
  /* без подтверждённого старта (играли без сети) — только личный рекорд */
  const off = await m.post('result', {...dailyBody('p4', 'x'), attempt: undefined});
  assert.equal(off.status, 'personal'); assert.equal(off.reason, 'nostart'); assert.equal(m.store.days.size, 1);
});

test('Q-13: при 29 чужих результатах чисел нет нигде, при 30 — место, участники и процент', async () => {
  const m = make({perMinute: 1e6});
  await crowd(m, 29);
  const a = await win(m, 'me', 60 * SEC);
  assert.equal(a.status, 'accepted');
  for (const k of ['place', 'total', 'faster']) assert.ok(!(k in a), k + ' не отдаётся до порога');
  const closed = await m.get('board', {d: D, u: 'me'});
  assert.deepEqual({ok: closed.ok, open: closed.open, placed: closed.placed}, {ok: true, open: false, placed: true}); assert.ok(!/\d/.test(closed.raw), 'в ответе до порога нет ни одного числа');
  await crowd(m, 1, () => 200 * SEC, 29);
  const open = await m.get('board', {d: D, u: 'me'});
  assert.equal(open.open, true); assert.equal(open.total, 31); assert.equal(open.top.length, 20); assert.equal(open.top[0].me, true); assert.equal(open.top[0].place, 1); assert.ok(!open.me, 'игрок в топе — отдельной строки нет');
  /* зритель без результата видит таблицу при 30 участниках, не при 29 */
  const m2 = make({perMinute: 1e6}); await crowd(m2, 29);
  assert.equal((await m2.get('board', {d: D, u: 'guest'})).open, false);
  await crowd(m2, 1, () => 200 * SEC, 29);
  const seen = await m2.get('board', {d: D, u: 'guest'});
  assert.equal(seen.open, true); assert.equal(seen.total, 30);
  /* победа при открытой таблице сразу несёт место и процент: быстрее всех тридцати */
  const b = await win(m2, 'me', 60 * SEC);
  assert.deepEqual({place: b.place, total: b.total, faster: b.faster}, {place: 1, total: 31, faster: 100});
});

test('Q-14: место — по первой допустимой победе дня, вторая, более быстрая, остаётся личной', async () => {
  const m = make({perMinute: 1e6});
  await crowd(m, 30);
  const a = await win(m, 'me', 300 * SEC);
  assert.equal(a.status, 'accepted'); assert.equal(a.place, 31); assert.equal(a.faster, 0);
  const b = await win(m, 'me', 40 * SEC);
  assert.equal(b.status, 'personal'); assert.equal(b.reason, 'repeat'); assert.equal(b.time, 300 * SEC, 'в таблице прежнее время'); assert.equal(b.place, 31);
  const row = m.store.days.get(D + '|me');
  assert.equal(row.time, 300 * SEC); assert.equal(row.attempt, 'att-31'); assert.equal(m.store.days.size, 31);
});

test('Q-15: неверный счёт, скрытая отмена и неизвестная версия в таблицу не попадают', async () => {
  const m = make({perMinute: 1e6});
  const go = async (u, change) => { const st = await m.post('start', startBody(u)); m.clock.t += 80 * SEC; return m.post('result', change(dailyBody(u, st.attempt, {step: 5 * SEC}))); };
  const score = await go('c1', b => ({...b, score: b.score + 10}));
  assert.deepEqual([score.status, score.reason], ['rejected', 'score']);
  /* отмена была (значит звёзд две), а в счёте и звёздах её нет */
  const undo = await go('c2', b => { const [first, ...rest] = b.log; return {...b, log: [first, ['u', first[1], 1], first, ...rest]}; });
  assert.deepEqual([undo.status, undo.reason], ['rejected', 'stars']);
  /* отмену вырезали из журнала, а ход, сделанный до неё, оставили: журнал не проигрывается */
  const cut2 = await go('c3', b => ({...b, log: [b.log[0], b.log[0], ...b.log.slice(1)]}));
  assert.deepEqual([cut2.status, cut2.reason], ['rejected', 'log']);
  const ver = await go('c4', b => ({...b, pv: 'r3g1m3o1a2'}));
  assert.deepEqual([ver.status, ver.reason], ['rejected', 'version']);
  const rules = await go('c5', b => ({...b, rules: 3}));
  assert.deepEqual([rules.status, rules.reason], ['rejected', 'version']);
  const stars = await go('c6', b => ({...b, stars: 2}));
  assert.deepEqual([stars.status, stars.reason], ['rejected', 'stars']);
  const deal = await go('c7', b => ({...b, deal: b.deal + ':1'}));
  assert.deepEqual([deal.status, deal.reason], ['rejected', 'deal']);
  assert.equal(m.store.days.size, 0); assert.equal(m.store.levels.size, 0);
  /* отклонённая попытка сгорела: исправленный результат по ней не принимается, решение прежнее */
  const st = await m.post('start', startBody('c8')); m.clock.t += 80 * SEC;
  const body = dailyBody('c8', st.attempt, {step: 5 * SEC});
  assert.equal((await m.post('result', {...body, score: 1})).status, 'rejected');
  const again = await m.post('result', body);
  assert.deepEqual([again.status, again.reason, again.again], ['rejected', 'score', true]); assert.equal(m.store.days.size, 0);
});

test('SV-04: помощь остаётся в журнале после отмены; честная партия с отменой и подсказкой принята со своими звёздами', async () => {
  const st0 = P.start(ORDER.deal, 2), g = play(st0, {step: 5 * SEC}), [first, ...rest] = g.log;
  const body = (log, r, h) => { const sc = P.score({rv: P.RULES_V, easy: false, r, n: 0, pairs: 12, ser: g.s.ser, h, s: g.s.shelved, f: 0, ms: g.ms, cls: 0}); return {mode: 'daily', d: D, deal: ORDER.deck, form: 'base', rules: P.RULES_V, time: g.ms, score: sc.total, stars: sc.stars, log}; };
  /* подсказка, ход, отмена хода, снова тот же ход: подсказка осталась (одна звезда), возврат посчитан */
  const log = [['h', 1000], first, ['u', first[1], 1], first, ...rest], honest = body(log, 1, 1);
  assert.equal(honest.stars, 1);
  const v = verify(P, honest);
  assert.ok(!v.reason, JSON.stringify(v)); assert.equal(v.sc.stars, 1); assert.equal(v.base.h, 1); assert.equal(v.base.r, 1);
  /* тот же журнал, но заявлено «без подсказки» */
  assert.equal(verify(P, {...honest, ...(({score, stars}) => ({score, stars}))(body(log, 1, 0))}).reason, 'score');
  /* подсказка обрывает серию: журнал без неё даёт другой счёт серий или тот же — но звёзд три */
  assert.equal(verify(P, body(g.log, 0, 0)).sc.stars, 3);
});

test('SV-04: перемешивание, третье место и несколько полей проигрываются теми же правилами, что в игре', async () => {
  /* перемешивание в начале заказа: сервер получает его без рисунков и раздаёт сам */
  const st0 = P.start(ORDER.deal, 2), mixed = P.reshuffle(st0, P.hashStr(ORDER.deck + ':0')).state, g = play(mixed, {step: 5 * SEC});
  const sc = P.score({rv: P.RULES_V, easy: false, r: 0, n: 0, pairs: 12, ser: g.s.ser, h: 0, s: g.s.shelved, f: 1, ms: g.ms, cls: 0});
  const daily = {mode: 'daily', d: D, deal: ORDER.deck, form: 'base', rules: P.RULES_V, time: g.ms, score: sc.total, stars: sc.stars, log: [['f', 500], ...g.log]};
  assert.ok(!verify(P, daily).reason); assert.equal(sc.stars, 1);
  /* в заказе третьего места нет (DY-03) */
  assert.equal(verify(P, {...daily, log: [['c', 100], ...daily.log]}).reason, 'log');
  /* расклад из двух полей: между ними ['n'] */
  const n = [...Array(60).keys()].map(i => i + 1).find(i => P.mapLevel(i).variants.some(v => v.parts > 1)), form = P.mapLevel(n).variants.find(v => v.parts > 1).form, two = levelBody('p', n, form);
  assert.ok(two.deal.includes('+') && two.log.some(a => a[0] === 'n'));
  assert.ok(!verify(P, two).reason, JSON.stringify(verify(P, two)));
  assert.equal(verify(P, {...two, log: two.log.filter(a => a[0] !== 'n')}).reason, 'log', 'второе поле без перехода не начинается');
  /* третье место в кампании открывается действием и остаётся; счёт от него не зависит */
  const one = levelBody('p', 12, P.mapLevel(12).variants[0].form);
  assert.ok(!verify(P, {...one, log: [['c', 0], ...one.log]}).reason);
  assert.equal(verify(P, {...one, log: [['c', 0], ['c', 0], ...one.log]}).reason, 'log');
  /* лёгкая попытка и чужая раздача в зачёт не идут */
  assert.equal(verify(P, {...one, deal: one.deal + 'x'}).reason, 'deal'); assert.equal(verify(P, {...one, map: 2}).reason, 'deal');
  /* учебный расклад прежней формулы (имя level:1) проверяется так же */
  const first = levelBody('p', 1, 'base');
  assert.equal(first.deal, 'level:1'); assert.ok(!verify(P, first).reason); assert.equal(first.stars, 3);
  /* правила класса (4В): мест на полке столько, сколько даёт класс, третьего нет, помощь — не больше запаса */
  const hr = P.helpRules({n: 6, cls: P.mapLevel(6).cls, klass: 'b'}), f6 = P.mapLevel(6).variants[0].form, d6 = levelDeal(6, f6), g6 = play(P.startPart(d6.list[0], hr.cap), {step: 2 * SEC}), L6 = P.mapLevel(6);
  const sc6 = P.score({rv: P.RULES_V, easy: false, r: 0, n: 6, pairs: g6.s.tiles.length / 2, ser: g6.s.ser, h: 0, s: g6.s.shelved, f: 0, ms: g6.ms, cls: L6.hard ? L6.cls : 0}), body6 = {mode: 'level', n: 6, deal: d6.deal, form: f6, map: d6.map, rules: P.RULES_V, help: 'class', time: g6.ms, score: sc6.total, stars: sc6.stars, log: g6.log};
  assert.equal(d6.list.length, 1); assert.ok(!verify(P, body6).reason, JSON.stringify(verify(P, body6)));
  assert.equal(verify(P, {...body6, log: [['c', 0], ...g6.log]}).reason, 'log', 'третьего места по правилам класса нет');
  assert.equal(verify(P, {...body6, log: [...Array(hr.lim.h + 1).fill(['h', 0]), ...g6.log]}).reason, 'help');
  assert.equal(verify(P, {...first, help: 'class'}).reason, 'help', 'на этом номере правил класса нет');
  /* время действий не убывает и не выходит за время партии */
  assert.equal(verify(P, {...one, log: one.log.map((a, i) => (i === 3 ? [a[0], 0, ...a.slice(2)] : a))}).reason, 'log');
  assert.equal(verify(P, {...one, time: one.time - 1, log: one.log}).reason, 'log');
  /* слишком долгий журнал обрывается */
  assert.equal(verify(P, two, {budget: -1, clock: (() => { let t = 0; return () => t++; })()}).reason, two.log.length >= 64 ? 'slow' : undefined);
});

test('SV-04: быстрее 0,5 с на пару не бывает; часы игры не обгоняют время сервера', async () => {
  const m = make();
  const st = await m.post('start', startBody('f1')); m.clock.t += 5 * SEC;
  const fast = await m.post('result', dailyBody('f1', st.attempt, {step: 400}));
  assert.deepEqual([fast.status, fast.reason], ['rejected', 'fast']);
  const st2 = await m.post('start', startBody('f2')); m.clock.t += 30 * SEC;
  const clock = await m.post('result', dailyBody('f2', st2.attempt, {step: 5 * SEC}));
  assert.deepEqual([clock.status, clock.reason], ['rejected', 'clock'], 'игра шла 60 с, а между стартом и финишем прошло 30');
  assert.equal(m.store.days.size, 0);
});

test('Q-48: пауза входит в зачётное время, поздний финиш остаётся личным, равные результаты делят место', async () => {
  const m = make({perMinute: 1e6});
  /* игра шла 60 с, с паузой от старта до финиша прошло 200 с */
  const paused = await win(m, 'p1', 200 * SEC, {game: 60 * SEC});
  assert.equal(paused.status, 'accepted'); assert.equal(paused.time, 200 * SEC);
  /* начат в 23:50 своей даты, закончен в 01:59 следующей — в зачёте; в 02:01 — нет */
  const lateTest = async (u, finishAt) => { m.clock.t = Date.UTC(2027, 0, 12, 23, 50); const st = await m.post('start', startBody(u)); m.clock.t = finishAt; return m.post('result', dailyBody(u, st.attempt, {step: 5 * SEC})); };
  const inTime = await lateTest('p2', Date.UTC(2027, 0, 13, 1, 59)), late = await lateTest('p3', Date.UTC(2027, 0, 13, 2, 1));
  assert.equal(inTime.status, 'accepted'); assert.deepEqual([late.status, late.reason], ['personal', 'late']); assert.ok(!m.store.days.has(D + '|p3'));
  /* новый заказ после полуночи за вчерашнюю дату не начинается */
  assert.equal((await m.post('start', startBody('p4'))).reason, 'date');
  /* равное время и равные очки — общее место; следующий идёт через одно */
  const m2 = make({perMinute: 1e6});
  await crowd(m2, 31, i => (i < 2 ? 100 : i === 2 ? 120 : 150 + i) * SEC);
  const b = await m2.get('board', {d: D, u: 'other-2'});
  assert.deepEqual(b.top.slice(0, 3).map(r => r.place), [1, 1, 3]); assert.equal(b.top[2].me, true); assert.equal(b.top[0].score, b.top[1].score);
  /* при равном времени выше тот, у кого больше очков: место считается и для строки вне топа */
  seedD(m2, 'x1', 100 * SEC, b.top[0].score + 1);
  m2.clock.t += RATE.cache + SEC;   /* строка пришла мимо этого экземпляра: верх таблицы он помнит полминуты */
  const b2 = await m2.get('board', {d: D, u: 'other-30'});
  assert.deepEqual(b2.top.slice(0, 3).map(r => r.place), [1, 2, 2]); assert.equal(b2.me.place, 32); assert.equal(b2.total, 32); assert.ok(!b2.top.some(r => r.me));
});

test('ST-06, Q-48: медиана появляется со 100 результатов и ничего не пересчитывает', async () => {
  const m = make({perMinute: 1e6});
  await crowd(m, 99, i => (61 + i) * SEC);
  assert.deepEqual(Object.keys(await m.get('norm', {mode: 'daily', d: D, u: 'me'})).filter(k => !['code', 'headers', 'raw'].includes(k)), ['ok'], 'до ста — без чисел');
  const before = JSON.stringify([...m.store.days]), first = m.store.decisions.get('other-0|att-1').json;
  /* сотый результат проверяется по той же норме 6 с на пару: счёт партии от числа результатов не зависит */
  const body = dailyBody('me', 'att-100', {step: 5 * SEC});
  const st = await m.post('start', startBody('me')); m.clock.t += 500 * SEC;
  const r = await m.post('result', {...body, attempt: st.attempt});
  assert.equal(r.status, 'accepted'); assert.equal(P.score({rv: 4, n: 0, pairs: 12, ms: body.time}).norm, 72);
  const norm = await m.get('norm', {mode: 'daily', d: D, u: 'me'});
  assert.equal(norm.median, Math.round((110 + 111) * SEC / 2));
  assert.equal(JSON.stringify([...m.store.days].slice(0, 99)), before, 'прежние результаты не тронуты'); assert.equal(m.store.decisions.get('other-0|att-1').json, first);
});

test('TM-01, TM-03: в кампании хранится одна лучшая победа игрока; процент — доля строго более медленных соперников', async () => {
  const m = make({perMinute: 1e6}), n = 7, form = P.mapLevel(n).variants[0].form, base = levelBody('x', n, form), k = [n, base.deal, form, P.RULES_V, base.map].join('|');
  const send = (u, step, attempt) => m.post('result', levelBody(u, n, form, {step, attempt}));
  const mine = await send('me', 3 * SEC);
  assert.equal(mine.status, 'accepted'); assert.ok(!('faster' in mine), 'соперников нет — процента нет');
  const t = mine.time;
  /* 29 соперников: 10 быстрее, 9 с тем же временем, 10 медленнее */
  for (let i = 0; i < 29; i++) seedL(m, k, 'o' + i, i < 10 ? t - 1000 : i < 19 ? t : t + 1000);
  m.clock.t += RATE.cache + SEC;   /* строки подложены мимо экземпляра: счётчики он помнит полминуты */
  assert.ok(!('faster' in await send('me', 3 * SEC, 'again-1')), '29 соперников — процента нет');
  seedL(m, k, 'o29', t + 5000);
  m.clock.t += RATE.cache + SEC;
  const r = await send('me', 3 * SEC, 'again-2');
  assert.equal(r.faster, Math.round(100 * 11 / 30), 'равное время процент не прибавляет');
  /* более медленная победа рекорд не портит, более быстрая — заменяет; строка у игрока одна */
  const slow = await send('me', 4 * SEC);
  assert.equal(slow.status, 'accepted'); assert.equal(m.store.levels.get(k + '|me').time, t); assert.equal(slow.faster, 0, 'процент — у этой победы: медленнее неё никого');
  await send('me', 2 * SEC);
  assert.ok(m.store.levels.get(k + '|me').time < t); assert.equal([...m.store.levels.keys()].filter(x => x.endsWith('|me')).length, 1);
  /* другая форма или номер — другой ключ */
  const tall = P.mapLevel(n).variants.find(v => v.form !== form);
  if (tall) { assert.equal((await m.post('result', levelBody('me', n, tall.form, {attempt: 'other-form'}))).status, 'accepted'); assert.equal([...m.store.levels.keys()].filter(x => x.endsWith('|me')).length, 2); }
  /* повтор той же партии возвращает прежнее решение */
  const dup = await send('me', 4 * SEC);
  assert.equal(dup.again, true);
  /* медиана по раскладу: до ста результатов её нет */
  assert.ok(!('median' in await m.get('norm', {mode: 'level', u: 'me', n: String(n), deal: base.deal, form, rules: '4', map: String(base.map)})));
  for (let i = 30; i < 99; i++) seedL(m, k, 'o' + i, t + 9000);
  m.clock.t += RATE.cache + SEC;   /* ответ о медиане экземпляр помнит полминуты */
  assert.equal(typeof (await m.get('norm', {mode: 'level', u: 'me', n: String(n), deal: base.deal, form, rules: '4', map: String(base.map)})).median, 'number');
});

test('TM-06: в таблице нет идентификаторов игроков; имя — только из списков игры, иначе «Игрок N»', async () => {
  const m = make({perMinute: 1e6});
  await crowd(m, 25);
  for (const [u, alias] of [['secret-ru', 'Ловкий Печник 12'], ['secret-en', 'Swift Stove Maker 3'], ['secret-free', 'Вася <b>Пупкин</b>'], ['secret-idx', [11, 11, 99]], ['secret-bad', [12, 0, 1]], ['secret-none', undefined]]) {
    const st = await m.post('start', startBody(u)); m.clock.t += 70 * SEC; const r = await m.post('result', {...dailyBody(u, st.attempt, {step: 5 * SEC}), alias}); assert.equal(r.status, 'accepted'); m.clock.t -= 70 * SEC;
  }
  const b = await m.get('board', {d: D, u: 'other-24'});
  assert.equal(b.open, true); assert.equal(b.total, 31);
  assert.ok(!/secret|other-|att-/.test(b.raw), 'ни одного идентификатора игрока или попытки');
  assert.deepEqual(b.top.slice(0, 6).map(r => r.alias).sort((x, y) => String(x).localeCompare(String(y))), [[1, 2, 12], [11, 11, 99], [3, 2, 3], null, null, null].sort((x, y) => String(x).localeCompare(String(y))));
  for (const r of b.top) { assert.deepEqual(Object.keys(r).filter(k => k !== 'me').sort(), ['alias', 'no', 'place', 'score', 'time']); assert.ok(r.no >= 1 && r.no <= 999); }
  assert.equal(b.me.place, 31); assert.deepEqual(b.me.alias, [1, 2, 7]);
  assert.equal(aliasOf(P, 'Зоркий Гончар 100'), ''); assert.equal(aliasOf(P, 'Зоркий Гончар 27'), '0.0.27'); assert.equal(aliasOf(P, {a: 1}), '');
});

test('SV-05, SV-08: лимит запросов, чужой источник и мусор ничего не пишут; события принимаются по-прежнему', async () => {
  const m = make();
  for (let i = 0; i < 30; i++) assert.equal((await m.get('board', {d: D, u: 'p1'})).code, 200);
  const stop = await m.post('start', startBody('p1'));
  assert.equal(stop.code, 429); assert.ok(+stop.headers['retry-after'] >= 1); assert.equal(m.store.attempts.size, 0);
  assert.equal((await m.post('start', startBody('p2'))).code, 200, 'другой игрок проходит');
  const alien = await m.post('start', startBody('p3'), {Origin: 'https://example.com'});
  assert.equal(alien.code, 403); assert.ok(!Object.keys(alien.headers).some(k => k.startsWith('access-control-'))); assert.equal(m.store.attempts.size, 1);
  const pre = await m.handle({httpMethod: 'OPTIONS', headers: {Origin: SITE}, queryStringParameters: {do: 'board'}});
  assert.equal(pre.statusCode, 204); assert.match(pre.headers['access-control-allow-methods'], /GET/);
  assert.equal((await m.get('board', {d: D, u: 'p4'})).headers['access-control-allow-origin'], SITE);
  /* не тот метод, нет такого маршрута, чужое тело */
  assert.equal((await m.call('GET', 'start', {})).code, 405); assert.equal((await m.call('POST', 'board', {})).code, 405); assert.equal((await m.call('GET', 'nope', {})).code, 404);
  const before = JSON.stringify([m.store.days.size, m.store.attempts.size, m.store.decisions.size, m.store.levels.size]);
  for (const body of ['{', '[]', '{"u":"p5"}', JSON.stringify({...dailyBody('p5', 'a'), log: []}), JSON.stringify({...dailyBody('p5', 'a'), log: Array(RATE.log + 1).fill(['h', 1])}), JSON.stringify({...dailyBody('p5', 'a'), u: 'a b'}), JSON.stringify({...dailyBody('p5', 'a'), time: -5}), JSON.stringify({...levelBody('p5', 7, 'base'), attempt: undefined}), JSON.stringify({...dailyBody('p5', 'a'), pad: 'x'.repeat(300000)})])
    assert.equal((await m.post('result', body)).code, 400, body.slice(0, 40));
  assert.equal((await m.get('board', {d: '2027-02-30', u: 'p5'})).code, 400); assert.equal((await m.get('board', {d: D})).code, 400);
  assert.equal(JSON.stringify([m.store.days.size, m.store.attempts.size, m.store.decisions.size, m.store.levels.size]), before);
  /* приём событий на том же адресе не изменился: без ?do= и с /events */
  const ev = {events: [{e: 'board_win', id: 'e1', u: 'p9', t: T, d: D, v: 'b7', ms: 61000}]};
  const a = await m.handle({httpMethod: 'POST', headers: {Origin: SITE}, body: JSON.stringify(ev)}), b = await m.handle({httpMethod: 'POST', headers: {Origin: SITE}, path: '/events', body: JSON.stringify(ev)});
  assert.deepEqual([JSON.parse(a.body), JSON.parse(b.body)], [{ok: true, saved: 1, repeated: 0}, {ok: true, saved: 0, repeated: 1}]);
  /* за шлюзом маршрут берётся из пути */
  const viaPath = await m.handle({httpMethod: 'GET', headers: {Origin: SITE}, path: '/board', queryStringParameters: {d: D, u: 'p6'}});
  assert.equal(JSON.parse(viaPath.body).open, false);
  /* без рейтинга (RATING не включён) этих маршрутов нет */
  const plain = createReceiver({store: memoryStore(), origins: [SITE], log: () => {}});
  assert.equal((await plain({httpMethod: 'GET', headers: {}, queryStringParameters: {do: 'board', d: D, u: 'p'}})).statusCode, 404);
});

test('сбой базы посреди результата: 503, место не выдано, следующая доставка проходит', async () => {
  const m = make(), st = await m.post('start', startBody('p1')); m.clock.t += 60 * SEC;
  const body = dailyBody('p1', st.attempt, {step: 4 * SEC});
  m.store.fail = new Error('база упала');
  assert.equal((await m.post('result', body)).code, 503); assert.equal(m.store.days.size, 0); assert.equal(m.store.decisions.size, 0);
  m.store.fail = null; m.clock.t += 20 * SEC;
  const r = await m.post('result', body);
  assert.equal(r.status, 'accepted'); assert.equal(r.time, 80 * SEC, 'время идёт до принятого финиша');
});

test('SV-04: копия правил для сервера совпадает с index.html, версий вне реестра сервер не знает', async () => {
  const part = cut(readFileSync(new URL('../index.html', import.meta.url), 'utf8')), reg = readRegistry();
  assert.equal(part.key, PV);
  assert.equal(reg[part.key]?.sha, part.sha, 'index.html изменился: node tools/receiver/build-pure.mjs');
  assert.equal(readFileSync(new URL(part.key + '.mjs', DIR), 'utf8'), moduleText(part));
  const load = pureLoader();
  assert.equal(await load('../core'), null); assert.equal(await load('r1g1m1o1a1'), null); assert.equal(await load('__proto__'), null);
  const S = await load(PV);
  assert.equal(S.orderDeal(D).deck, ORDER.deck); assert.equal(await load(PV), S, 'модуль загружается один раз');
});

test('служебные адреса есть только у локального сервера; локальный сервер проходит «старт → результат → таблица» по HTTP', async () => {
  const cloud = readFileSync(new URL('../tools/receiver/yc/index.js', import.meta.url), 'utf8') + readFileSync(new URL('../tools/receiver/yc/rating.mjs', import.meta.url), 'utf8') + readFileSync(new URL('../tools/receiver/yc/core.mjs', import.meta.url), 'utf8');
  assert.ok(!/\/_test|seedDay|seedLevel|local\.mjs/.test(cloud));
  assert.deepEqual(Object.keys(createRating({store: memoryStore(), pures: pureLoader()}).routes), ['start', 'result', 'board', 'norm']);
  const {server} = localServer();
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const url = 'http://127.0.0.1:' + server.address().port, page = 'http://localhost:8780', today = new Date().toJSON().slice(0, 10), order = P.orderDeal(today);
  const req = async (path, body, method = 'POST') => { const r = await fetch(url + path, {method, body: body && JSON.stringify(body), headers: {'content-type': 'text/plain', origin: page}}); assert.equal(r.headers.get('access-control-allow-origin'), page); return r.json(); };
  try {
    assert.equal((await fetch(url + '/?do=board&d=' + today + '&u=p', {headers: {origin: 'https://example.com'}})).status, 403);
    const st = await req('/?do=start', {u: 'me', d: today, deal: order.deck, form: 'base', pv: PV, rules: P.RULES_V});
    assert.equal(st.ok, true);
    await req('/_test', {clock: 70 * SEC, seedDay: {d: today, count: 30, from: 90 * SEC}});
    const g = play(P.start(order.deal, 2), {step: 5 * SEC}), sc = P.score({rv: P.RULES_V, easy: false, r: 0, n: 0, pairs: 12, ser: g.s.ser, h: 0, s: g.s.shelved, f: 0, ms: g.ms, cls: 0});
    const res = await req('/result', {u: 'me', alias: [2, 3, 4], pv: PV, rules: P.RULES_V, mode: 'daily', d: today, deal: order.deck, form: 'base', attempt: st.attempt, time: g.ms, score: sc.total, stars: sc.stars, log: g.log});
    assert.equal(res.status, 'accepted'); assert.equal(res.place, 1); assert.equal(res.total, 31); assert.equal(res.faster, 100);
    const board = await req('/board?d=' + today + '&u=me', null, 'GET');
    assert.equal(board.open, true); assert.equal(board.top[0].me, true); assert.deepEqual(board.top[0].alias, [2, 3, 4]);
  } finally { server.close(); }
});

test('слой YDB: чтения идут раньше записей, подсчёты таблицы — в снимке без записей, значения уходят параметрами, столбцы есть в схеме', async () => {
  class V { constructor(...a) { this.a = a; } }
  const kinds = {Utf8: V, Utf8Type: V, Timestamp: V, Optional: V, List: V, Struct: V, Int64: V, Uint32: V, Uint64: V}, calls = [], modes = [], builds = [];
  const answers = q => (q.startsWith('DECLARE $d AS Utf8; DECLARE $u AS Utf8; SELECT attempt') ? [{attempt: 'a1', t0: BigInt(T), state: 'open', deal: ORDER.deck, build: 'b7'}]
    : q === SQL.daySlots ? [{slot: 3, n: 2n}, {slot: 400, n: 38n}] : q === SQL.dayBefore ? [{ahead: 1n, c: 3n}] : q === SQL.levelSlots ? [{slot: 3, n: 40n}] : q === SQL.levelRange ? [{c: 0n}]
    : q.includes('SELECT u, alias') ? [{u: 'x', alias: '1.2.3', time_ms: 61000n, score: 200n}] : []);
  const client = {retryTransaction: async (o, f) => {
    assert.ok(['serializableReadWrite', 'snapshotReadOnly'].includes(o.isolation), o.isolation); modes.push(o.isolation);
    const mark = calls.length, out = await f({execute: async (q, p) => { calls.push(q); if (q === SQL.setAttempt) builds.push(p.build.a[0]); for (const k of Object.keys(p)) assert.ok(q.includes('DECLARE $' + k + ' '), k); for (const m of q.matchAll(/\$(\w+)/g)) assert.ok(m[1] in p, 'параметр ' + m[1]); return {resultSets: [{rows: answers(q)}]}; }});
    const mine = calls.slice(mark), firstWrite = mine.findIndex(q => /UPSERT/.test(q)), lastRead = mine.findLastIndex(q => /SELECT/.test(q) && !/UPSERT/.test(q));
    if (firstWrite >= 0) assert.ok(lastRead < firstWrite, 'чтение после записи: ' + mine[lastRead]?.slice(0, 60));
    /* снимок ничего не пишет; запись не считает строки таблицы: ни COUNT, ни чтения по индексу, ни сортировки */
    if (o.isolation === 'snapshotReadOnly') assert.equal(firstWrite, -1, 'запись в снимке');
    else for (const q of mine) assert.ok(!/COUNT|VIEW|ORDER BY|SUM\(/.test(q), 'подсчёт внутри записи: ' + q.slice(0, 80));
    return out; }};
  const store = ydbStore(client, kinds), clock = {t: T}, rating = createRating({store, pures: pureLoader(), now: () => clock.t, newId: () => 'a2'}), handle = createReceiver({store, origins: [SITE], now: () => clock.t, log: () => {}, rating});
  const post = async (route, body) => JSON.parse((await handle({httpMethod: 'POST', headers: {Origin: SITE}, queryStringParameters: {do: route}, body: JSON.stringify(body)})).body);
  const st = await post('start', startBody('p1', {restart: true}));
  assert.equal(st.attempt, 'a2');
  clock.t += 60 * SEC;
  const mark = calls.length, r = await post('result', dailyBody('p1', 'a1', {step: 4 * SEC}));
  /* два игрока в более быстром отрезке, один впереди в своём, трое в своём не медленнее: место 4, медленнее 35 из 40 */
  assert.equal(r.status, 'accepted'); assert.equal(r.total, 41); assert.equal(r.place, 4); assert.equal(r.faster, Math.round(100 * 35 / 40));
  /* S8d: результат читает таблицу дня ограниченно — счётчики отрезков и один подсчёт по индексу в пределах своего отрезка */
  assert.deepEqual(calls.slice(mark).filter(q => /FROM day_results/.test(q) && !/WHERE d = \$d AND u = \$u/.test(q)), [SQL.dayBefore]); assert.match(SQL.dayBefore, /rk >= \$lo AND rk < \$hi/);
  /* S8d: сборка попытки не затирается пустой строкой при закрытии */
  assert.equal(builds.at(-1), 'b7', 'при закрытии попытки сборка остаётся прежней');
  const b = JSON.parse((await handle({httpMethod: 'GET', headers: {Origin: SITE}, queryStringParameters: {do: 'board', d: D, u: 'p1'}})).body);
  assert.equal(b.open, true); assert.deepEqual(b.top[0], {place: 1, alias: [1, 2, 3], no: b.top[0].no, time: 61000, score: 200});
  await post('result', levelBody('p1', 7, P.mapLevel(7).variants[0].form));
  const n = JSON.parse((await handle({httpMethod: 'GET', headers: {Origin: SITE}, queryStringParameters: {do: 'norm', mode: 'daily', d: D, u: 'p1'}})).body);
  assert.equal(n.ok, true);
  for (const k of ['decision', 'setDecision', 'attempts', 'setAttempt', 'day', 'addDay', 'bumpDay', 'daySlots', 'dayBefore', 'dayLog', 'setDayLog', 'level', 'setLevel', 'bumpLevel', 'levelSlots', 'levelRange']) assert.ok(calls.includes(SQL[k]), k);
  assert.ok(calls.includes(SQL.dayTop(RATE.top))); assert.throws(() => SQL.dayTop('1; DROP TABLE day_results')); assert.throws(() => SQL.dayTimes(0, '1; DROP TABLE day_results'));
  assert.ok(modes.includes('snapshotReadOnly'));
  const schema = readFileSync(new URL('../tools/receiver/yc/schema.yql', import.meta.url), 'utf8');
  for (const [t, cols] of Object.entries({rate_attempts: ['d', 'u', 'attempt', 't0', 'state', 'deal', 'build', 'updated_at'], rate_decisions: ['u', 'attempt', 'body', 'created_at'], day_results: ['d', 'u', 'alias', 'time_ms', 'score', 'rk', 'attempt', 'finished_at'], day_slots: ['d', 'slot', 'n'], day_logs: ['d', 'h', 'u', 'created_at'], level_best: ['k', 'u', 'time_ms', 'score', 'updated_at'], level_slots: ['k', 'slot', 'n']})) {
    const body = schema.match(new RegExp(`CREATE TABLE ${t} \\(([\\s\\S]*?)\\n\\)`))[1];
    for (const c of cols) assert.match(body, new RegExp(`(^|[\\s,])${c} (Utf8|Int64|Uint32|Uint64|Timestamp)`), t + '.' + c);
    for (const q of calls.filter(q => new RegExp(`(INTO|FROM) ${t}\\b`).test(q))) for (const c of (q.match(/\(([a-z_0-9, ]+)\) VALUES/) || ['', ''])[1].split(', ').filter(Boolean)) assert.ok(cols.includes(c), t + ': ' + c);
  }
  /* результаты зачёта не чистятся по сроку (SV-06) */
  for (const t of ['day_results', 'level_best']) assert.ok(!new RegExp(`CREATE TABLE ${t} \\([\\s\\S]*?\\n\\) WITH \\(TTL`).test(schema.slice(schema.indexOf('CREATE TABLE ' + t)).split('CREATE TABLE')[1] ? 'CREATE TABLE' + schema.slice(schema.indexOf('CREATE TABLE ' + t)).split('CREATE TABLE')[1] : ''), t);
});

/* ---------- S8d: правки по проверке безопасности ---------- */

test('S8d-1: таблица дня не читает все строки даты; верх и счётчики экземпляр помнит полминуты; счётчики равны числу строк', async () => {
  const m = make({perMinute: 1e6}), N = 3000;
  /* 3000 участников: времена от 40 с до 20 минут */
  for (let i = 0; i < N; i++) seedD(m, 'seed-' + i, 40 * SEC + i * 387);
  const counted = () => [...m.store.daySlots].filter(([k]) => k.startsWith(D + '|')).reduce((n, [, v]) => n + v, 0), slots = () => [...m.store.daySlots.keys()].length;
  assert.equal(counted(), N); assert.ok(slots() < 200, 'отрезков ' + slots());
  /* игрок из верха: читаются счётчики отрезков, 20 строк верха и ни одной лишней; второй запрос в те же полминуты строк не читает вовсе */
  m.store.reads = 0;
  const a = await m.get('board', {d: D, u: 'seed-3'});
  assert.equal(a.total, N); assert.equal(a.top.length, 20); assert.equal(a.top[3].me, true); assert.equal(m.store.reads, 20 + slots());
  await m.get('board', {d: D, u: 'seed-5'}); assert.equal(m.store.reads, 20 + slots(), 'верх и счётчики взяты из памяти экземпляра');
  /* игрок из середины таблицы: место — по счётчикам и строкам своего отрезка, а не счётом полутора тысяч строк впереди */
  m.store.reads = 0;
  const far = await m.get('board', {d: D, u: 'seed-1500'});
  assert.equal(far.me.place, 1501); assert.ok(m.store.reads <= 40, 'прочитано строк: ' + m.store.reads);
  /* результат игрока из середины: то же; за десять минут партии память экземпляра устарела, счётчики отрезков читаются заново */
  m.store.reads = 0;
  const mid = await win(m, 'middle', 40 * SEC + 1500 * 387 + 100);
  assert.equal(mid.status, 'accepted'); assert.equal(mid.place, 1502); assert.equal(mid.total, N + 1); assert.equal(mid.faster, Math.round(100 * (N - 1501) / N));
  assert.ok(m.store.reads <= slots() + 40, 'прочитано строк: ' + m.store.reads);
  assert.equal(counted(), N + 1); assert.equal(m.store.days.size, N + 1);
  /* свой принятый результат виден сразу, без ожидания: и число участников, и место */
  const mine = await m.get('board', {d: D, u: 'middle'});
  assert.equal(mine.total, N + 1); assert.equal(mine.me.place, 1502);
  const quick = await win(m, 'quick', 40 * SEC + 3 * 387 + 100);
  assert.equal(quick.place, 5); assert.equal((await m.get('board', {d: D, u: 'quick'})).top[4].me, true);
  /* медиана: читаются строки одного отрезка, а не половина таблицы */
  m.clock.t += RATE.cache + SEC; m.store.reads = 0;
  const all = [...m.store.days.values()].map(r => r.time).sort((x, y) => x - y), med = await m.get('norm', {mode: 'daily', d: D, u: 'seed-9'});
  assert.equal(med.median, Math.round((all[all.length / 2 - 1] + all[all.length / 2]) / 2)); assert.ok(m.store.reads <= slots() + 60, 'прочитано строк: ' + m.store.reads);
  /* строка, пришедшая мимо экземпляра, появляется не позже чем через полминуты */
  m.clock.t += RATE.cache + SEC; await m.get('board', {d: D, u: 'seed-3'});
  seedD(m, 'late', 10 * SEC);
  assert.equal((await m.get('board', {d: D, u: 'seed-3'})).top[0].time, 40 * SEC);
  m.clock.t += RATE.cache + SEC;
  assert.equal((await m.get('board', {d: D, u: 'seed-3'})).top[0].time, 10 * SEC);
  /* но сам игрок, которого нет в сохранённом верхе, а он туда попадает, видит себя сразу */
  seedD(m, 'late2', 11 * SEC);
  const l2 = await m.get('board', {d: D, u: 'late2'});
  assert.equal(l2.top[1].me, true); assert.ok(!l2.me); assert.equal(l2.total, N + 4);
  /* отрезки: границы растут, время любой партии попадает ровно в один, их меньше 600 */
  assert.ok(EDGE.length < 600); assert.ok(EDGE.at(-1) > 26 * 3600 * SEC);
  for (const t of [0, 999, 1000, 1019, 1020, 61234, 93.6e6]) { const b = slotOf(t); assert.ok(EDGE[b] <= t && (b + 1 === EDGE.length || t < EDGE[b + 1]), 'время ' + t); }
  /* счётчики расклада кампании равны числу строк и после улучшения рекорда */
  const n = 7, form = P.mapLevel(n).variants[0].form, lv = () => [...m.store.levelSlots.values()];
  for (const u of ['a', 'b', 'c']) assert.equal((await m.post('result', levelBody(u, n, form, {step: 2 * SEC + u.charCodeAt(0)}))).status, 'accepted');
  await m.post('result', levelBody('a', n, form, {step: 3 * SEC}));
  assert.equal(lv().reduce((x, y) => x + y, 0), 3);
  assert.equal((await m.post('result', levelBody('a', n, form, {step: 1500}))).status, 'accepted');
  assert.equal(lv().reduce((x, y) => x + y, 0), 3); assert.ok(lv().every(v => v >= 0)); assert.equal(m.store.levels.size, 3);
});

test('S8d-2: чтение таблицы и медианы — только с разрешённого источника; без Origin 403 и ни одной записи', async () => {
  const m = make();
  for (const route of ['board', 'norm']) {
    const r = await m.get(route, {d: D, u: 'p1'}, {});
    assert.equal(r.code, 403, route); assert.ok(!Object.keys(r.headers).some(k => k.startsWith('access-control-')));
    assert.equal((await m.get(route, {d: D, u: 'p1'}, {'Sec-Fetch-Site': 'cross-site'})).code, 403);
  }
  assert.equal(m.store.rate.size, 0, 'отказ не пишет даже в лимит запросов');
  assert.equal((await m.get('board', {d: D, u: 'p1'})).code, 200); assert.equal(m.store.rate.size, 1);
  /* POST без Origin (curl, сервер площадки) проходит, как и приём событий */
  assert.equal((await m.post('start', startBody('p2'), {})).code, 200);
});

test('S8d-3: кампания — номер в пределах, журнал согласован с итогом, темп не быстрее 0,5 с на пару, хранение ограничено', async () => {
  const m = make({perMinute: 1e6}), n = 7, form = P.mapLevel(n).variants[0].form, honest = levelBody('h', n, form);
  assert.equal((await m.post('result', honest)).status, 'accepted');
  /* все ходы на нулевой миллисекунде, время приписано */
  const zero = {...levelBody('z', n, form), attempt: 'z1'}; zero.log = zero.log.map(a => [a[0], 0, ...a.slice(2)]);
  const rz = await m.post('result', zero);
  assert.equal(rz.status, 'rejected'); assert.ok(['fast', 'log'].includes(rz.reason));
  /* ходы честные, но итог на минуту позже последнего хода */
  const tail = levelBody('t', n, form), time = tail.time + 60 * SEC, L = P.mapLevel(n, tail.map), g = tail.log.filter(a => a[0] === 'p').length;
  const sc = P.score({rv: P.RULES_V, easy: false, r: 0, n, pairs: g, ser: 0, h: 0, s: 0, f: 0, ms: time, cls: L.hard ? L.cls : 0});
  const rt = await m.post('result', {...tail, time, score: sc.total, stars: sc.stars});
  assert.equal(rt.status, 'rejected');
  /* все пары одной пачкой в конце: общее время большое, а поле разобрано за миллисекунды */
  const burst = levelBody('b', n, form); burst.log = burst.log.map((a, i) => [a[0], burst.time - (burst.log.length - i), ...a.slice(2)]);
  assert.deepEqual([(await m.post('result', burst)).status, (await m.post('result', burst)).reason], ['rejected', 'fast']);
  assert.equal(m.store.levels.size, 1, 'в сравнение попала только честная партия');
  /* номера за пределом не проверяются и не хранятся */
  const before = m.store.decisions.size, far = await m.post('result', {...honest, u: 'far', n: 99999, attempt: 'far-1'});
  assert.deepEqual([far.status, far.reason], ['personal', 'range']); assert.equal(m.store.levels.size, 1); assert.equal(m.store.decisions.size, before);
  assert.equal((await m.get('norm', {mode: 'level', u: 'h', n: '99999', deal: honest.deal, form, rules: '4', map: String(honest.map)})).code, 400);
  /* на расклад хранится не больше RATE.keep строк: новый игрок сверх предела получает сравнение, но строки не оставляет */
  const keep = RATE.keep, k = [n, honest.deal, form, P.RULES_V, honest.map].join('|'), rowsOf = () => [...m.store.levelSlots].filter(([x]) => x.startsWith(k + '|')).reduce((a, [, v]) => a + v, 0);
  try {
    RATE.keep = 40;
    for (let i = 0; i < 39; i++) seedL(m, k, 'o' + i, honest.time + 1000 + i);
    m.clock.t += RATE.cache + SEC;   /* строки пришли мимо экземпляра */
    const over = await m.post('result', levelBody('over', n, form, {step: 2 * SEC + 7}));
    assert.equal(over.status, 'accepted'); assert.equal(typeof over.faster, 'number'); assert.ok(!m.store.levels.has(k + '|over')); assert.equal(rowsOf(), 40);
    /* тот, у кого строка уже есть, свой рекорд улучшает */
    const better = await m.post('result', levelBody('h', n, form, {step: 1500}));
    assert.equal(better.status, 'accepted'); assert.equal(m.store.levels.get(k + '|h').time, better.time); assert.equal(rowsOf(), 40); assert.equal(m.store.levels.size, 40);
  } finally { RATE.keep = keep; }
});

test('S8d-4: журнал любого вида — отказ с сохранённым решением, а не сбой', async () => {
  const m = make({perMinute: 1e6}), errors = [];
  const handle = createReceiver({store: m.store, origins: [SITE], now: () => m.clock.t, log: (...a) => errors.push(a), rating: createRating({store: m.store, pures: pureLoader(), now: () => m.clock.t, perMinute: 1e6})});
  const post = async body => { const r = await handle({httpMethod: 'POST', headers: {Origin: SITE}, queryStringParameters: {do: 'result'}, body: typeof body === 'string' ? body : JSON.stringify(body)}); return {code: r.statusCode, ...JSON.parse(r.body)}; };
  const n = 7, form = P.mapLevel(n).variants[0].form, base = levelBody('c', n, form), deep = '['.repeat(5000) + ']'.repeat(5000);
  const crooked = [[[{toString: 1}, 0]], [['p', 0, {valueOf: 1}, 2]], [['p', 0, '1', '2']], [[null, 0]], [['pp', 0]], [['p']], [[['p'], 0]], [['p', 1.5, 0, 1]], [['p', -1, 0, 1]], [[]], ['p'], [{0: 'p', 1: 0, length: 2}]];
  let i = 0;
  for (const log of crooked) {
    const body = {...base, attempt: 'crook-' + ++i, log}, r = await post(body);
    assert.deepEqual([r.code, r.status, r.reason], [200, 'rejected', 'log'], JSON.stringify(log));
    const again = await post(body);
    assert.equal(again.again, true, 'решение сохранено: ' + JSON.stringify(log));
  }
  const r = await post(JSON.stringify({...base, attempt: 'deep'}).replace(/"log":\[.*\]\]/, '"log":[[' + deep + ',0]]'));
  assert.deepEqual([r.code, r.status, r.reason], [200, 'rejected', 'log']);
  assert.equal(errors.length, 0, 'в журнал ошибок ничего не попало'); assert.equal(m.store.levels.size, 0);
  /* в заказе дня кривой журнал сжигает попытку и тоже отвечает отказом */
  const st = await m.post('start', startBody('d1')); m.clock.t += 60 * SEC;
  const bad = await m.post('result', {...dailyBody('d1', st.attempt, {step: 4 * SEC}), log: [[{toString: 1}, 0]]});
  assert.deepEqual([bad.code, bad.status, bad.reason], [200, 'rejected', 'log']); assert.equal(m.store.attempts.get(D + '|d1|' + st.attempt).state, 'bad'); assert.equal(m.store.days.size, 0);
});

test('S8d-5: «Заново» во время проверки закрывает попытку — её результат не принимается', async () => {
  const store = memoryStore(), clock = {t: T}, load = pureLoader();
  let ids = 0, hook = null;
  const rating = createRating({store, now: () => clock.t, newId: () => 'att-' + ++ids, perMinute: 1e6, pures: async pv => { const h = hook; hook = null; if (h) await h(); return load(pv); }});
  const handle = createReceiver({store, origins: [SITE], now: () => clock.t, log: () => {}, rating});
  const post = async (route, body) => JSON.parse((await handle({httpMethod: 'POST', headers: {Origin: SITE}, queryStringParameters: {do: route}, body: JSON.stringify(body)})).body);
  const a = await post('start', startBody('p1')); clock.t += 60 * SEC;
  const body = dailyBody('p1', a.attempt, {step: 4 * SEC});
  let b = null;
  hook = async () => { b = await post('start', startBody('p1', {restart: true})); };   /* сервер уже прочитал попытку A открытой и ушёл проверять журнал */
  const r = await post('result', body);
  assert.equal(b.attempt, 'att-2');
  assert.deepEqual([r.status, r.reason], ['rejected', 'closed']);
  assert.equal(store.days.size, 0); assert.equal(store.attempts.get(D + '|p1|att-1').state, 'closed'); assert.equal(store.attempts.get(D + '|p1|att-2').state, 'open');
  /* новая попытка играется и принимается как обычно */
  clock.t += 60 * SEC;
  assert.equal((await post('result', dailyBody('p1', b.attempt, {step: 4 * SEC}))).status, 'accepted');
});

test('S8d-6, S8d-7: старт отдаёт версию; сборка попытки сохраняется до конца', async () => {
  const m = make(), st = await m.post('start', startBody('p1'));
  assert.equal(st.pv, PV); assert.equal(st.rules, P.RULES_V); assert.equal(st.attempt, 'att-1'); assert.equal(st.t0, T);
  const again = await m.post('start', startBody('p1'));
  assert.equal(again.pv, PV); assert.equal(again.attempt, 'att-1');
  m.clock.t += 60 * SEC;
  await m.post('result', dailyBody('p1', st.attempt, {step: 4 * SEC}));
  const row = m.store.attempts.get(D + '|p1|att-1');
  assert.equal(row.state, 'done'); assert.equal(row.build, 'b1');
  assert.deepEqual(await m.store.read(r => r.attempts(D, 'p1')), [{attempt: 'att-1', t0: T, state: 'done', deal: ORDER.deck, build: 'b1'}]);
});

test('S8d-8: служебный адрес локального сервера не принимает чужую страницу', async () => {
  const {server} = localServer();
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const url = 'http://127.0.0.1:' + server.address().port + '/_test', send = headers => fetch(url, {method: 'POST', body: JSON.stringify({clock: 1000}), headers: {'content-type': 'text/plain', ...headers}});
  try {
    const evil = await send({origin: 'https://evil.example'});
    assert.equal(evil.status, 403); assert.equal(evil.headers.get('access-control-allow-origin'), null);
    assert.equal((await send({origin: 'http://localhost.evil.example'})).status, 403);
    assert.equal((await send({origin: 'http://localhost:8780'})).status, 200);
    assert.equal((await send({})).status, 200, 'без Origin с этого же компьютера (curl, сценарии)');
    /* таблица без Origin закрыта и здесь, со страницы localhost открыта */
    const today = new Date().toJSON().slice(0, 10), board = 'http://127.0.0.1:' + server.address().port + '/?do=board&d=' + today + '&u=p';
    assert.equal((await fetch(board)).status, 403); assert.equal((await fetch(board, {headers: {origin: 'http://localhost:8780'}})).status, 200);
  } finally { server.close(); }
});

test('S8d-10: тот же журнал заказа до миллисекунды у другого игрока в таблицу не идёт', async () => {
  const m = make({perMinute: 1e6});
  const run = async (u, same) => { const st = await m.post('start', startBody(u)); const t = m.clock.t; m.clock.t += 60 * SEC; const body = dailyBody(u, st.attempt, {step: 4 * SEC, same}); const r = await m.post('result', body); m.clock.t = t; return {r, body}; };
  const first = await run('bot-1', true), copy = await run('bot-2', true), other = await run('human', false);
  assert.equal(first.r.status, 'accepted'); assert.deepEqual(copy.body.log, first.body.log);
  assert.deepEqual([copy.r.status, copy.r.reason], ['personal', 'copy']); assert.ok(!m.store.days.has(D + '|bot-2')); assert.ok(!('place' in copy.r));
  assert.equal(other.r.status, 'accepted', 'партия, отличная хоть на миллисекунду, — своя');
  assert.equal(m.store.days.size, 2); assert.equal(m.store.dayLogs.size, 2);
  /* повтор копии получает то же решение */
  assert.equal((await m.post('result', copy.body)).again, true);
});

test('S8e: результат заказа, дошедший позже 15 с после победы, не в зачёт и места не занимает; следующая победа — в таблице', async () => {
  const m = make(), u = 'late-1';
  /* игра шла took мс, результат дошёл ещё через lag мс; wall — что заявила игра (по умолчанию правду) */
  const run = async (who, took, lag, x = {}) => {
    const st = await m.post('start', startBody(who, {restart: true}));
    assert.equal(st.ok, true, JSON.stringify(st));
    m.clock.t += took + lag;
    const body = dailyBody(who, st.attempt, {step: Math.floor(took / 13)});
    return {st, body: {...body, ...(x.wall === null ? {} : {wall: x.wall ?? took})}, r: null};
  };
  await crowd(m, 30);
  /* связь пропала на 10 минут: победа остаётся личным рекордом, в таблице игрока нет */
  const a = await run(u, 60 * SEC, 600 * SEC), ra = await m.post('result', a.body);
  assert.equal(ra.status, 'personal', JSON.stringify(ra)); assert.equal(ra.reason, 'delay'); assert.equal(ra.place, undefined);
  let b = await m.get('board', {d: D, u});
  assert.equal(b.total, 30); assert.ok(!b.me && !b.top.some(r => r.me) && !b.placed, 'опоздавшего в таблице нет');
  /* повтор той же доставки — прежнее решение */
  const again = await m.post('result', a.body);
  assert.equal(again.reason, 'delay'); assert.equal(again.again, true);
  /* следующая победа доставлена сразу: она и идёт в зачёт, со своим временем */
  const c = await run(u, 50 * SEC, 2 * SEC), rc = await m.post('result', c.body);
  assert.equal(rc.status, 'accepted', JSON.stringify(rc)); assert.equal(rc.time, 52 * SEC); assert.equal(rc.place, 1); assert.equal(rc.total, 31);
  /* опоздание в пределах допуска — в зачёт, время серверное */
  const d = await run('late-2', 60 * SEC, RATE.delay - SEC), rd = await m.post('result', d.body);
  assert.equal(rd.status, 'accepted', JSON.stringify(rd)); assert.equal(rd.time, 60 * SEC + RATE.delay - SEC);
  const e = await run('late-3', 60 * SEC, RATE.delay + SEC), re = await m.post('result', e.body);
  assert.equal(re.reason, 'delay', JSON.stringify(re));
  /* подделки: завышенный wall при опоздании даёт место с серверным (долгим) временем — выгоды нет; wall больше времени сервера — отказ по часам;
     заниженный wall при честной доставке лишь выбрасывает собственный результат */
  const f = await run('late-4', 60 * SEC, 600 * SEC, {wall: 660 * SEC}), rf = await m.post('result', f.body);
  assert.equal(rf.status, 'accepted', JSON.stringify(rf)); assert.equal(rf.time, 660 * SEC);
  const g = await run('late-5', 60 * SEC, 0, {wall: 60 * SEC + RATE.net + SEC}), rg = await m.post('result', g.body);
  assert.equal(rg.status, 'rejected', JSON.stringify(rg)); assert.equal(rg.reason, 'clock');
  const h = await run('late-6', 60 * SEC, 0, {wall: 60 * SEC - RATE.delay - SEC}), rh = await m.post('result', h.body);
  assert.equal(rh.reason, 'delay', JSON.stringify(rh));
  /* сборка без поля wall судится по-прежнему: место по времени сервера */
  const i = await run('late-7', 60 * SEC, 600 * SEC, {wall: null}), ri = await m.post('result', i.body);
  assert.equal(ri.status, 'accepted', JSON.stringify(ri)); assert.equal(ri.time, 660 * SEC);
  /* поле чужого вида — запрос не принят */
  const j = await run('late-8', 60 * SEC, 0, {wall: -5}), rj = await m.post('result', j.body);
  assert.equal(rj.code, 400);
});

test('S8f: место за дату уже есть — опоздавшая или поздняя повторная победа отвечает этим местом, а не просьбой сыграть ещё раз', async () => {
  const m = make(), u = 'placed-1';
  await crowd(m, 30);
  const first = await win(m, u, 50 * SEC);
  assert.equal(first.status, 'accepted', JSON.stringify(first)); assert.equal(first.place, 1); assert.equal(first.total, 31);
  /* повтор заказа: победа без связи, результат дошёл через 10 минут */
  const st = await m.post('start', startBody(u, {restart: true}));
  m.clock.t += 60 * SEC + 600 * SEC;
  const late = await m.post('result', {...dailyBody(u, st.attempt, {step: Math.floor(60 * SEC / 13)}), wall: 60 * SEC});
  assert.equal(late.status, 'personal', JSON.stringify(late)); assert.equal(late.reason, 'repeat'); assert.equal(late.place, 1); assert.equal(late.total, 31); assert.equal(late.time, 50 * SEC);
  /* то же после закрытия даты: место прежнее */
  const st2 = await m.post('start', startBody(u, {restart: true}));
  m.clock.t += 20 * 3600 * SEC;
  const over = await m.post('result', {...dailyBody(u, st2.attempt, {step: Math.floor(60 * SEC / 13)}), wall: 20 * 3600 * SEC});
  assert.equal(over.status, 'personal', JSON.stringify(over)); assert.equal(over.reason, 'repeat'); assert.equal(over.place, 1);
  /* у кого места нет, причины прежние */
  const st3 = await m.post('start', startBody('placed-2', {restart: true}));
  assert.equal(st3.ok, false, 'старт на закрытую дату не выдаётся: ' + JSON.stringify(st3));
});

test('особые плитки: сервер принимает расклад №4 с замками и №13 с морозными плитками, а расклад прежней сборки без них — тоже', async () => {
  const m = make({perMinute: 1e6});
  for (const n of [4, 13]) {
    const form = P.mapLevel(n).variants[0].form, withFx = levelBody('fx' + n, n, form, {fx: true}), plain = levelBody('old' + n, n, form);
    assert.ok(/:x1$/.test(withFx.deal), withFx.deal); assert.ok(!/:x1/.test(plain.deal), plain.deal);
    for (const body of [withFx, plain]) { const r = await m.post('result', body); assert.equal(r.code, 200, JSON.stringify(r)); assert.notEqual(r.reason, 'deal', JSON.stringify(r)); assert.notEqual(r.reason, 'log', JSON.stringify(r)); assert.notEqual(r.status, 'rejected', JSON.stringify(r)); }
  }
  const form = P.mapLevel(4).variants[0].form, bad = levelBody('cheat', 4, form, {fx: true}), part = P.dealParts(4, form, {pool: P.poolAt(4), fx: true})[0], lk = part.lk[0];
  const st = P.startPart(part, 2), twin = st.tiles.findIndex((t, i) => i !== lk && t.face === st.tiles[lk].face);
  bad.log = [['p', 2000, lk, twin], ...bad.log.map(a => [a[0], a[1] + 2000, ...a.slice(2)])]; bad.attempt = 'cheat-1';
  const r = await m.post('result', bad);
  assert.notEqual(r.status, 'accepted', 'пара с плиткой под замком до ключей — не ход: ' + JSON.stringify(r));
});
