/* Клиентская часть рейтинга (ТЗ 3.2, §7–8; SV-03, SV-04, TM-08): журнал партии, который пишет игра, и его проверка сервером.
   Партия играется функциями блока PURE в том же порядке, в каком их вызывает игра; сервер проверяет журнал своей копией правил. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PURE as P} from './pure.mjs';
import {createReceiver} from '../tools/receiver/yc/core.mjs';
import {createRating} from '../tools/receiver/yc/rating.mjs';
import {memoryStore} from '../tools/receiver/yc/memory.mjs';
import {pureLoader} from '../tools/receiver/yc/pures.mjs';
import {stampPage} from '../tools/stamp.mjs';

const SITE = 'https://rock-n-rol-23.github.io', src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
/* тексты рейтинга лежат в rate.js: он добавляет их к словарям игры, когда загружен */
const rateSrc = readFileSync(new URL('../rate.js', import.meta.url), 'utf8'), RTX = Object.fromEntries(['ru', 'en', 'pt'].map(l => [l, new Function('return ' + rateSrc.match(new RegExp('Object\\.assign\\(P\\.TXT\\.' + l + ', (\\{.*\\})\\);'))[1])()]));
function server() {
  const store = memoryStore(), rating = createRating({store, pures: pureLoader(), now: () => Date.UTC(2027, 0, 12, 10)}), handle = createReceiver({store, origins: [SITE], log: () => {}, rating});
  return async body => { const r = await handle({httpMethod: 'POST', headers: {Origin: SITE, 'Content-Type': 'text/plain'}, queryStringParameters: {do: 'result'}, body: JSON.stringify(body)}); return {code: r.statusCode, ...JSON.parse(r.body)}; };
}
/* расклад из двух полей, сыгранный как в игре: ход, подсказка, отмена, третье место, перемешивание, второе поле начато заново */
function game({cut = true} = {}) {
  const n = [...Array(60).keys()].map(i => i + 1).find(i => P.mapLevel(i).variants.some(v => v.parts > 1)), form = P.mapLevel(n).variants.find(v => v.parts > 1).form;
  const list = P.dealParts(n, form, {ver: P.MAP_V, pool: P.poolAt(n)}), L = P.mapLevel(n, P.verOf(list[0].deck)), slots = L.cap || [2, 3];
  let lg = [], ms = 0, s = P.startPart(list[0], slots[0]), opened = false, h = 0, r = 0, f = 0, xs = 0, shelved = 0, ser = 0, pairs = 0;
  const kinds = new Set(), jot = (k, ...a) => { ms += 1500; lg = P.jot(lg, ms, k, ...a); kinds.add(k); };
  const move = m => { if (m.t === 'pair') { jot('p', m.a, m.b); s = P.pair(s, m.a, m.b); } else { jot('s', m.a); s = P.shelve(s, m.a); } };
  const solve = () => { const sol = P.solve(s, 20000); assert.ok(sol && sol.moves.length, 'решатель разбирает поле'); sol.moves.forEach(move); assert.ok(P.cleared(s)); };
  const open = i => { const st = P.startPart(list[i], slots[0]); return opened ? P.widen(st, slots[1]) : st; };
  move(P.solve(s, 20000).moves[0]);
  jot('h'); s = P.snap(s); h++;
  jot('u', 1); s = P.undo(s); r++;
  if (slots[1] > s.cap) { jot('c'); s = P.widen(s, slots[1]); opened = true; }
  let q = null; try { q = P.reshuffle(s, P.hashStr(list[0].deck + ':' + s.shuffles)); } catch (e) { q = null; }
  if (q && !q.same) { jot('f'); s = q.state; f++; }
  solve();
  shelved += s.shelved; ser += s.ser; pairs += s.tiles.length / 2;
  const t0 = ms; lg = P.jot(lg, ms, 'n'); kinds.add('n'); s = open(1);
  P.solve(s, 20000).moves.slice(0, 2).forEach(move);
  /* поле начато заново: время партии возвращается к концу первого поля */
  xs += s.shelved; lg = P.jot(cut ? P.jotCut(lg, t0) : lg, t0, 'z'); kinds.add('z'); if (!cut) lg[lg.length - 1][1] = t0; ms = t0; s = open(1);
  solve();
  shelved += s.shelved + xs; ser += s.ser; pairs += s.tiles.length / 2;
  const sc = P.score({rv: P.RULES_V, easy: false, r, n, pairs, ser, h, s: shelved, f, cls: L.hard ? L.cls : 0, ms});
  return {kinds, body: {u: 'p0123456789abcdef', alias: [1, 2, 7], build: 'b1', pv: P.pvKey(), rules: P.RULES_V, mode: 'level', n, deal: list.map(p => p.deck).join('+'), form, map: P.verOf(list[0].deck), attempt: 'g1', time: ms, score: sc.total, stars: sc.stars, log: lg}};
}

test('журнал: время не убывает, после «Заново» поля поздние записи встают на новое время, предел длины', () => {
  let lg = P.jot([], 10.4, 'p', 1, 2); lg = P.jot(lg, 30, 's', 4); lg = P.jot(lg, 20, 'h');
  assert.deepEqual(lg, [['p', 10, 1, 2], ['s', 30, 4], ['h', 30]]);
  assert.deepEqual(P.jotCut(lg, 15), [['p', 10, 1, 2], ['s', 15, 4], ['h', 15]]);
  assert.equal(P.jot(null, 5, 'p', 1, 2), null, 'партия без журнала его не заводит'); assert.equal(P.jotCut(undefined, 5), null);
  assert.equal(P.jot(Array.from({length: 6000}, () => ['h', 1]), 2, 'h'), null, 'длиннее предела — журнала нет, партия в рейтинг не идёт');
  assert.ok(P.readLog(lg)); for (const bad of [null, 'x', [['p']], [['pp', 1]], [['p', -1]], [['p', 1.5]], [['p', 1, 2, 3, 4]], [[1, 2]]]) assert.equal(P.readLog(bad), null, JSON.stringify(bad));
  assert.equal(P.pvKey(), 'r' + P.RULES_V + 'g' + P.GEN + 'm' + P.MAP_V + 'o' + P.ORD_V + 'a' + P.ART_V);
});
test('журнал хранится вместе с партией; партия прежней сборки читается без журнала', () => {
  const o = P.orderDeal('2027-01-12'), s0 = P.start(o.deal, 2), m = P.solve(s0, 20000).moves[0], s = m.t === 'pair' ? P.pair(s0, m.a, m.b) : P.shelve(s0, m.a);
  const c = {mode: 'day', id: 'pabc', deck: o.deck, sil: o.sil, date: '2027-01-12', m: 0, ov: 1, ms: 900, lg: [m.t === 'pair' ? ['p', 900, m.a, m.b] : ['s', 900, m.a]]};
  const packed = JSON.parse(JSON.stringify(P.packGame(c, s))), back = P.restoreGame(packed);
  assert.deepEqual(back.c.lg, c.lg); assert.equal(P.moves(back.state).length, 1);
  const {lg, ...old} = packed; assert.equal(P.restoreGame(old).c.lg, undefined, 'без журнала партия доигрывается, но в рейтинг не идёт');
  assert.equal(P.restoreGame({...packed, lg: [['p', 'x']]}).c.lg, undefined, 'испорченный журнал отбрасывается, партия цела');
  assert.equal('lg' in P.packGame({...c, lg: undefined}, s), false, 'без рейтинга сохранение прежнее');
});
test('расклад из двух полей с подсказкой, отменой, третьим местом, перемешиванием и полем заново: сервер принимает журнал', async () => {
  const g = game(), post = server(), r = await post(g.body);
  for (const k of ['p', 'h', 'u', 'n', 'z']) assert.ok(g.kinds.has(k), 'в партии было действие ' + k);
  assert.equal(r.status, 'accepted', JSON.stringify(r));
  assert.ok(JSON.stringify(g.body).length < 20000, 'тело результата небольшое');
});
test('подделки по тому же журналу сервер отклоняет: спрятанная отмена, приписанный счёт, время без поправки после «Заново»', async () => {
  const g = game(), post = server();
  const hid = await post({...g.body, attempt: 'g2', log: g.body.log.filter(a => a[0] !== 'u')}); assert.equal(hid.status, 'rejected', JSON.stringify(hid)); assert.equal(hid.reason, 'log');
  const hint = await post({...g.body, attempt: 'g3', log: g.body.log.filter(a => a[0] !== 'h')}); assert.equal(hint.status, 'rejected', JSON.stringify(hint));
  const more = await post({...g.body, attempt: 'g4', score: g.body.score + 1}); assert.equal(more.status, 'rejected'); assert.equal(more.reason, 'score');
  const raw = await post({...game({cut: false}).body, attempt: 'g5'}); assert.equal(raw.status, 'rejected', 'журнал, где время идёт назад, не принимается'); assert.equal(raw.reason, 'log');
});
test('TM-08: адрес рейтинга в выкладке пуст и задаётся только в отладочном блоке', () => {
  const p = stampPage(src, {sha: 'abc1234', stamp: '2026-12-25T10:00:00Z', url: 'https://example.test/x/', title: 'Узорелло — найди пару', text: 'Текст'});
  assert.match(p, /let RATE = '';/); assert.ok(!/RATE = (?!'')/.test(p), 'в выкладке адрес рейтинга нигде не присваивается'); assert.ok(!/qs\.(get|has)\('rate'\)/.test(p));
  assert.match(src, /if \(qs\.has\('rate'\)\) RATE = qs\.get\('rate'\);/);
});
test('тексты рейтинга: оба языка, без запрещённого слова, сроки и проценты подставляются', () => {
  for (const l of ['ru', 'en', 'pt']) for (const k of ['rateRule', 'rateTip', 'rateCheck', 'rateOk', 'rateLate', 'ratePlace', 'rateFirst', 'rateOwn', 'rateOff', 'rateFast', 'boardT', 'boardB', 'boardN', 'boardMed', 'boardLoad', 'boardNone', 'sharePlace', 'dataRate', 'nameSayR']) { const s = RTX[l][k]; assert.ok(s && !/израз/i.test(s), l + ' ' + k); assert.equal(P.TXT[l][k], undefined, 'текст рейтинга остался в странице: ' + k); }
  assert.match(RTX.ru.rateTip, /Время в таблице идёт и на паузе/); assert.match(RTX.ru.ratePlace, /\{n\} из \{of\}/);
  assert.deepEqual(Object.keys(RTX.ru), Object.keys(RTX.en)); assert.deepEqual(Object.keys(RTX.ru), Object.keys(RTX.pt));
});

test('S8f: шаг игрового времени не бывает отрицательным и не больше 30 секунд; игра считает время партии только им', () => {
  assert.equal(P.lapse(10_000, 4_000), 6_000);
  assert.equal(P.lapse(4_000, 124_000), 0, 'часы перевели на две минуты назад');
  assert.equal(P.lapse(124_000, 4_000), 30_000, 'часы перевели на две минуты вперёд');
  assert.equal(P.lapse(5_000, 5_000), 0);
  assert.equal(P.lapse(NaN, 5_000), 0);
  /* партия с переводом часов туда и обратно: время не убывает */
  let ms = 0, last = 1_000_000; const seen = [];
  for (const now of [1_003_000, 1_006_000, 886_000, 889_000, 1_009_000, 1_012_000]) { ms += P.lapse(now, last); last = now; seen.push(ms); }
  assert.deepEqual(seen, [3000, 6000, 6000, 9000, 39000, 42000]);
  /* в коде игры нет своего счёта шага мимо этой функции */
  assert.equal((src.match(/P\.lapse\(/g) || []).length, 2);
  assert.ok(!/cur\.ms = \(cur\.ms \|\| 0\) \+ Math\.min/.test(src) && !/Math\.min\(Date\.now\(\) - lastAct/.test(src), 'прежний счёт без нижней границы остался');
  /* строки карточки для отказа по часам есть на обоих языках */
  for (const l of ['ru', 'en']) assert.ok(RTX[l].rateClock && RTX[l].rateLate, l);
});
