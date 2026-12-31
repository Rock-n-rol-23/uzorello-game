/* Этап 3 ТЗ 3.2: заказ дня — общая раздача на дату, участки золотой рамы, счёт по датам, перенос */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE as P} from './pure.mjs';
import {NODES} from '../tools/wv-lib.mjs';

const D = '2026-12-24', days = (from, n) => Array.from({length: n}, (_, i) => P.shiftDay(from, i));
const win = (o, id, date, p = 300, items) => P.orderWin(o, {id, date, p}, items);

test('DY-02, MP-08: заказ даты — 24 плитки одной формы, шесть рисунков трёх семей; имя раздачи несёт версию генератора, заказа, форму, правила и дату', () => {
  const q = P.orderDeal(D);
  assert.equal(q.deal.tiles.length, 24);
  assert.equal(q.deal.form, 'base');
  assert.match(q.deck, new RegExp('^order:' + P.GEN + ':' + P.ORD_V + ':s\\d+:r' + P.RULES_V + ':' + D));
  const faces = [...new Set(q.deal.tiles.map(t => t.face))];
  assert.equal(faces.length, 6);
  for (const f of faces) { assert.ok(P.POOL.includes(f), 'рисунок не из общего набора: ' + f); assert.equal(q.deal.tiles.filter(t => t.face === f).length, 4); }
  assert.equal(new Set(faces.map(f => P.FAMILY[f])).size, 3, 'три семьи по два рисунка');
});

test('DY-02: раздача зависит только от даты — два вызова дают одно и то же, соседние даты разное', () => {
  const key = q => JSON.stringify([q.deck, q.deal.tiles]);
  assert.equal(key(P.orderDeal(D)), key(P.orderDeal(D)));
  const list = days(D, 6).map(d => P.orderDeal(d));
  assert.equal(new Set(list.map(key)).size, 6);
  for (let i = 1; i < list.length; i++) assert.notEqual(P.scheme(list[i].deal), P.scheme(list[i - 1].deal), 'вчерашняя схема повторилась');
  assert.equal(P.orderDeal('2026-13-01'), null);
});

test('MP-08: у заказа есть решение — записанный порядок пар разбирает поле, решатель подтверждает (30 дат)', () => {
  for (const d of days('2026-12-20', 30)) {
    const q = P.orderDeal(d), s0 = P.start(q.deal);
    assert.equal(s0.cap, 2, 'два места полки');
    let s = s0; for (const [a, b] of q.deal.solution) s = P.pair(s, a, b);
    assert.ok(P.cleared(s), d + ': записанное решение не разбирает поле');
    assert.equal(P.solve(s0, NODES).status, 'solved', d);
    assert.ok(P.ease(q.deal) >= .5, d + ': раздача не прощает ошибок');
  }
});

test('DY-04, Q-36: участок рамы — один за дату; повтор, вторая запись той же партии и пропуски дат ничего не ломают', () => {
  let o = P.newOrders(), r = win(o, 'a', '2026-12-21');
  assert.deepEqual([r.first, r.part, r.item, r.done, r.prev], [true, 1, 'frame', false, 0]);
  o = r.o;
  r = win(o, 'a', '2026-12-21'); assert.ok(r.again && r.part === 1 && r.o === o, 'вторая запись той же партии');
  r = win(o, 'b', '2026-12-21', 320); assert.deepEqual([r.first, r.part, r.prev], [false, 0, 300]); o = r.o;
  assert.equal(o.best['2026-12-21'], 320);
  r = win(o, 'c', '2026-12-23'); assert.equal(r.part, 2); o = r.o;
  r = win(o, 'd', '2026-12-26'); assert.deepEqual([r.part, r.done], [3, true]); o = r.o;
  assert.deepEqual(o.parts.frame, ['2026-12-21', '2026-12-23', '2026-12-26']);
  assert.equal(o.n, 3);
  const v = P.orderView(o, '2026-12-27');
  assert.deepEqual([v.parts, v.of, v.open, v.pick, v.reward, v.won], [3, 3, true, 0, 'none', false]);
});

test('DY-05, Q-38: выбор орнамента хранится отдельно, откладывается и меняется; до готовой рамы выбора нет', () => {
  let o = win(win(P.newOrders(), 'a', '2026-12-21').o, 'b', '2026-12-22').o;
  assert.equal(P.setOrn(o, 'frame', 1), o, 'рама ещё не готова');
  o = win(o, 'c', '2026-12-23').o;
  assert.equal(P.orderView(o, '2026-12-24').pick, 0, 'выбор отложен');
  const a = P.setOrn(o, 'frame', 2); assert.equal(P.orderView(a, '2026-12-24').pick, 2);
  assert.equal(P.orderView(P.setOrn(a, 'frame', 1), '2026-12-24').pick, 1);
  assert.equal(P.setOrn(a, 'frame', 3), a); assert.equal(P.setOrn(a, 'frame', 2), a);
  assert.equal(P.orderView(P.readOrders(JSON.parse(JSON.stringify(a))), '2026-12-24').pick, 2, 'после перезапуска выбор на месте');
});

test('DY-08: после готовой рамы награды-предмета нет, расклад остаётся; новый предмет каталога начинается со следующей даты', () => {
  let o = P.newOrders(); for (const [i, d] of ['2026-12-21', '2026-12-22', '2026-12-23'].entries()) o = win(o, 'g' + i, d).o;
  assert.equal(P.orderItem(o, '2026-12-23'), null); assert.equal(P.orderItem(o, '2026-12-24'), null);
  const r = win(o, 'x', '2026-12-24'); assert.deepEqual([r.first, r.part, r.item], [true, 0, null]); assert.equal(r.o.n, 4);
  const two = [...P.ORD_ITEMS, {id: 'lamp', parts: 2, orns: 2}];
  assert.equal(P.orderItem(o, '2026-12-23', two), null, 'в день, когда рама готова, новый предмет не начинается');
  assert.equal(P.orderItem(o, '2026-12-24', two).id, 'lamp');
  assert.equal(P.orderView(o, '2026-12-24', two).item, 'lamp');
});

test('DY-06, Q-37: вчерашний заказ, законченный сегодня, идёт за свою дату и не занимает сегодняшнюю', () => {
  let o = P.newOrders();
  const y = win(o, 'old', '2026-12-23'); o = y.o;
  assert.equal(P.orderView(o, '2026-12-24').reward, 'part', 'сегодняшняя награда цела');
  const t = win(o, 'new', '2026-12-24');
  assert.deepEqual([y.part, t.part], [1, 2]);
  assert.deepEqual(t.o.parts.frame, ['2026-12-23', '2026-12-24']);
});

test('ST-04: в звание идёт лучший счёт даты, улучшение даёт разницу; порядок дат 24 → 23 → 24 не начисляет дважды', () => {
  let pr = P.newProgress(), o = P.newOrders();
  const play = (id, date, p) => { const r = win(o, id, date, p); o = r.o; pr = P.recordWin(pr, {mode: 'day', n: 0, p, stars: 1, deal: date, date, prev: r.prev, newDay: r.first, s: 0, f: 0, h: 0, sec: 60, norm: 72, pairs: 12, most: 2}).pr; };
  play('a', '2026-12-24', 300); assert.equal(pr.pts, 300);
  play('b', '2026-12-23', 200); assert.equal(pr.pts, 500);
  play('c', '2026-12-24', 300); assert.equal(pr.pts, 500, 'повтор 300 ничего не добавляет');
  play('d', '2026-12-24', 320); assert.equal(pr.pts, 520, 'улучшение с 300 до 320 добавляет 20');
  assert.equal(pr.days, 2);
});

test('DY-07: две копии записи объединяются по датам, а не складываются', () => {
  let a = P.newOrders(), b = P.newOrders();
  a = win(win(a, 'a1', '2026-12-21', 300).o, 'a2', '2026-12-22', 250).o;
  b = win(win(b, 'b1', '2026-12-21', 340).o, 'b2', '2026-12-25', 200).o;
  const m = P.mergeOrders(a, b);
  assert.deepEqual(m.best, {'2026-12-21': 340, '2026-12-22': 250, '2026-12-25': 200});
  assert.deepEqual(m.parts.frame, ['2026-12-21', '2026-12-22', '2026-12-25']);
  assert.equal(m.n, 3);
  assert.deepEqual(P.mergeOrders(m, m).parts, m.parts, 'повторное слияние ничего не добавляет');
  assert.deepEqual(P.mergeOrders(a, a).best, a.best);
  const c = win(P.mergeOrders(a, b), 'c', '2026-12-26'); assert.equal(c.part, 0, 'рама уже полная');
});

test('запись заказов читается терпимо: мусор отбрасывается, прежний вид из переноса { best } принимается', () => {
  assert.deepEqual(P.readOrders(null), P.newOrders());
  assert.deepEqual(P.readOrders('x'), P.newOrders());
  const o = P.readOrders({best: {'2026-12-24': 300, 'нет': 5, '2026-12-25': -1, '2026-02-30': 100}, parts: {frame: ['2026-12-24', '2026-12-24', 'x', '2026-12-25', '2026-12-26', '2026-12-27'], other: ['2026-12-24']}, pick: {frame: 9}, n: 'много'});
  assert.deepEqual(o.best, {'2026-12-24': 300});
  assert.deepEqual(o.parts, {frame: ['2026-12-24', '2026-12-25', '2026-12-26']});
  assert.equal(o.pick.frame, 2); assert.equal(o.n, 1);
  assert.deepEqual(P.readOrders({pick: {frame: 1}}).pick, {}, 'выбор без готовой рамы не хранится');
});

test('DY-01: доступ — вариант а после №5, вариант б после №2; у кого расклад дня уже был, доступ остаётся', () => {
  const pass = n => P.passUpTo(P.newProgress(), n + 1), none = P.newPanno();
  assert.equal(P.orderAccess(pass(2), none, 'a'), false); assert.equal(P.orderAccess(pass(4), none, 'a'), false); assert.equal(P.orderAccess(pass(5), none, 'a'), true);
  assert.equal(P.orderAccess(pass(1), none, 'b'), false); assert.equal(P.orderAccess(pass(2), none, 'b'), true);
  assert.equal(P.orderAccess(pass(1), {...none, got: [{m: 17, date: D}]}, 'a'), true);
  assert.equal(P.orderAccess({...pass(1), days: 1}, none, 'a'), true);
});

test('перенос (§15.3): участки рамы, выбор и счёт по датам проходят через строку и сливаются по датам', () => {
  let o = P.newOrders(); for (const [i, d] of ['2026-12-21', '2026-12-22', '2026-12-23'].entries()) o = win(o, 'g' + i, d, 300 + i).o;
  o = P.setOrn(o, 'frame', 2);
  const pr = P.passUpTo(P.newProgress(), 8), str = P.exportPack({pr, main: null, panno: null, orders: o, set: {}}, D), back = P.exportRead(str);
  assert.ok(back.ok);
  assert.deepEqual(back.data.orders.parts, o.parts); assert.deepEqual(back.data.orders.pick, {frame: 2}); assert.deepEqual(back.data.orders.best, o.best);
  const mine = win(P.newOrders(), 'm', '2026-12-22', 500).o, r = P.importApply({pr: P.passUpTo(P.newProgress(), 6), main: null, panno: null, orders: mine, set: {}}, back.data, {});
  assert.equal(r.orders.best['2026-12-22'], 500); assert.deepEqual(r.orders.parts.frame, o.parts.frame); assert.equal(r.orders.n, 3);
});

test('запись партии заказа: признак общей раздачи переживает сохранение', () => {
  const q = P.orderDeal(D), c = {mode: 'day', id: 'o1', deck: q.deck, sil: 1, date: D, m: 0, ov: 1, ms: 0}, rec = JSON.parse(JSON.stringify(P.packGame(c, P.start(q.deal)))), back = P.restoreGame(rec);
  assert.equal(rec.ov, 1); assert.ok(back); assert.equal(back.c.ov, 1); assert.equal(back.c.date, D);
  assert.deepEqual(back.state.tiles.map(t => t.face), q.deal.tiles.map(t => t.face));
});

test('знак за раму: три участка золотой рамы дают знак «panno», прежнее условие тоже действует', () => {
  const pr = P.passUpTo(P.newProgress(), 8);
  assert.equal(P.recordWin(pr, {mode: 'day', n: 0, p: 300, stars: 1, deal: D, date: D, prev: 0, newDay: true, gold: 3, panno: 0, s: 0, f: 0, h: 0, sec: 60, norm: 72, pairs: 12, most: 2}).marks.includes('panno'), true);
  assert.equal(P.recordWin(pr, {mode: 'day', n: 0, p: 300, stars: 1, deal: D, date: D, prev: 0, newDay: true, gold: 2, panno: 0, s: 0, f: 0, h: 0, sec: 60, norm: 72, pairs: 12, most: 2}).marks.includes('panno'), false);
});
