/* Запись второй версии, перенос первой и раздача «Башен» для сравнения (разделы 05 и 08 ТЗ) */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {PURE as P} from './pure.mjs';
const js = v => JSON.parse(JSON.stringify(v));
const LIM = 20000;
const same = (a, b) => { for (const k of ['form', 'cap', 'shelf', 'gone', 'shelved', 'shuffles', 'tiles']) assert.deepEqual(a[k], b[k], k); assert.deepEqual(P.moves(a), P.moves(b)); };
/* партия №4: пара, полка, перемешивание, третье место, ещё полка */
const old4 = () => {
  let s = P.start(P.dealLevel(4, 'base'));
  s = P.pair(s, ...P.pairs(s)[0]); s = P.shelve(s, s.tiles.findIndex((t, i) => P.open(s, i)));
  s = P.reshuffle(s, 77).state; s = P.widen(s);
  return P.shelve(s, s.tiles.findIndex((t, i) => P.open(s, i) && !s.shelf.includes(i) && !s.shelf.some(k => s.tiles[k].face === t.face)));
};
const ctx = (over = {}) => ({mode: 'main', id: 'p1', deck: 'level:4', sil: 3, lvl: 4, ms: 1200, ...over});

test('раздачи первой версии не изменились: старые ходы попадают в те же плитки', () => {
  const h = createHash('sha256');
  for (let n = 1; n <= 60; n++) for (const f of ['base', 'tall']) if (f === 'base' || P.hasTall(n)) { const d = P.dealLevel(n, f); h.update(n + f + d.tiles.map(t => [t.x, t.y, t.z, t.face]).join(';')); }
  assert.equal(h.digest('hex').slice(0, 16), '73064739ae84f351');
});
test('перенос старой партии: №4 с полкой, третьим местом и перемешиванием остаётся на том же ходу', () => {
  const s = old4(), v1 = js(P.pack(4, s)), was = JSON.stringify(v1), rec = P.migrate(v1, 'old');
  assert.equal(JSON.stringify(v1), was);
  const back = P.restoreGame(js(rec));
  same(back.state, s); assert.equal(back.state.cap, 3); assert.equal(back.c.lvl, 4); assert.equal(back.c.deck, 'level:4'); assert.equal(rec.gen, 1);
  let a = back.state, b = s;
  for (let k = 0; k < 2; k++) { a = P.undo(a); b = P.undo(b); same(a, b); }
});
test('перенос: любая испорченная старая запись даёт null', () => {
  for (const o of [null, {}, {v: 1, lvl: 4, form: 'base', moves: [{t: 'pair', a: 0, b: 0}]}, {v: 2}, {v: 1, lvl: 4, form: 'tall', moves: []}]) assert.equal(P.migrate(o, 'x'), null);
});
test('запись второй версии: обычная партия и партия дня читаются обратно целиком', () => {
  same(P.restoreGame(js(P.packGame(ctx(), old4()))).state, old4());
  const d = P.dayDeal('2026-12-23', 18); let s = P.start(d.deal);
  s = P.pair(s, ...d.deal.solution[0]); s = P.shelve(s, s.tiles.findIndex((t, i) => P.open(s, i)));
  const c = {mode: 'day', id: 'd1', deck: d.deck, sil: 1, date: '2026-12-23', m: 18, ms: 5, rv: 3}, back = P.restoreGame(js(P.packGame(c, s)));
  same(back.state, s); assert.deepEqual(back.c, c);
});
test('рисунки лежат в самой записи: номер генератора и имя раздачи на чтение не влияют', () => {
  const rec = js(P.packGame(ctx(), old4())); rec.gen = 9; rec.deck = 'level:4:другая';
  same(P.restoreGame(rec).state, old4());
});
test('запись второй версии: каждая порча поля даёт null', () => {
  const ok = js(P.packGame(ctx(), old4())), bad = (k, v) => assert.equal(P.restoreGame({...ok, [k]: v}), null, k + '=' + JSON.stringify(v));
  assert.ok(P.restoreGame(ok));
  for (const [k, l] of Object.entries({v: [1, 3, '2'], gen: [0, -1, '1', null], id: ['', 5, 'x'.repeat(65)], deck: ['', 1], cap: [1, 4, '2', undefined], mode: ['train', '', null], lvl: [0, -1, 2.5, '4'], sil: [9, -1, 'a', null, 'length'], form: ['tall', 'x', '__proto__'],
    faces: [[], null, ok.faces.slice(1), ok.faces.map(() => P.FACES), ok.faces.map((f, i) => (i ? f : (f + 1) % 12))], moves: [null, [{t: 'pair', a: 0, b: 1}, {t: 'pair', a: 0, b: 1}], [{}]]})) for (const v of l) bad(k, v);
  assert.equal(P.restoreGame(null), null); assert.equal(P.restoreGame('x'), null);
  const day = js(P.packGame({mode: 'day', id: 'd', deck: 'day', sil: 1, date: '2026-12-23', m: 18}, P.start(P.dayDeal('2026-12-23', 18).deal)));
  assert.ok(P.restoreGame(day));
  for (const date of ['2026-02-30', '23.12.2026', null, '2026-1-1']) assert.equal(P.restoreGame({...day, date}), null, String(date));
  for (const m of [-1, 24, null, 1.5]) assert.equal(P.restoreGame({...day, m}), null, String(m));
});
test('«Башни»: раздача B — те же 48 плиток и 12 рисунков, 4 пары на старте, записанное решение разбирает поле; A прежняя', () => {
  const a = P.dealMain(4, 'base'), b = P.dealMain(4, 'base', true);
  assert.deepEqual(a, P.dealLevel(4, 'base'));
  assert.deepEqual(b.tiles.map(t => [t.x, t.y, t.z]), a.tiles.map(t => [t.x, t.y, t.z]));
  assert.equal(new Set(b.tiles.map(t => t.face)).size, 12); assert.equal(P.pairs(P.start(a)).length, 3); assert.equal(P.pairs(P.start(b)).length, 4);
  assert.ok(P.cleared(P.run(P.start(b), b.solution.map(([x, y]) => ({t: 'pair', a: x, b: y})))));
  assert.equal(P.solve(P.start(b), LIM).status, 'solved');
  for (const n of [1, 5, 9, 14]) { assert.deepEqual(P.dealMain(n, 'base', true), P.dealLevel(n, 'base')); assert.equal(P.mainDeck(n, true), 'level:' + n); }
  assert.equal(P.mainDeck(4, true), 'level:4:pilot');
});
test('модель случайных ходов: у A 7,80 %, у B 57,94 %', () => {
  const win = d => { const memo = new Map(), f = s => { if (P.cleared(s)) return 1; const k = s.gone.map(g => +g).join(''); if (memo.has(k)) return memo.get(k); const p = P.pairs(s), v = p.length ? p.reduce((q, [a, b]) => q + f(P.pair(s, a, b)), 0) / p.length : 0; memo.set(k, v); return v; }; return [(f(P.start(d)) * 100).toFixed(2), memo.size]; };
  assert.deepEqual(win(P.dealMain(4, 'base')), ['7.80', 2466]); assert.deepEqual(win(P.dealMain(4, 'base', true)), ['57.94', 2014]);
});
