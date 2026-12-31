/* Расклад дня, выдача узоров и история (разделы 06–08 ТЗ) */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE as P} from './pure.mjs';
const D = k => P.shiftDay('2026-12-22', k), O = P.ORDER;
const day = (p, k, id = 'd' + k, clean = false, at = k) => P.award(p, {id, mode: 'day', m: P.dayMotif(p, D(k)), date: D(at), clean});
const first = () => P.award(P.newPanno(), {id: 'w1', mode: 'main', date: D(0), clean: true}).p;

test('порядок узоров: ель, кувшин, месяц, колокол, груша, ладья, бабочка', () => {
  assert.deepEqual(O.map(m => P.WORDS.ru[m][0]), ['ель', 'крынка', 'месяц', 'колокол', 'груша', 'ладья', 'бабочка']);
});
test('даты: сдвиг через месяц, год, високосный день и перевод часов', () => {
  assert.equal(P.shiftDay('2026-12-31', 1), '2027-01-01'); assert.equal(P.shiftDay('2028-02-28', 1), '2028-02-29'); assert.equal(P.shiftDay('2027-03-01', -1), '2027-02-28'); assert.equal(P.shiftDay('2027-03-28', 1), '2027-03-29');
  assert.ok(P.isDate('2028-02-29')); assert.ok(!P.isDate('2027-02-29')); assert.ok(!P.isDate('2026-13-01'));
});
test('расклад дня: 400 дней подряд 24 плитки, четыре с мотивом игрока, записанный порядок разбирает поле, вчерашняя схема не повторяется', () => {
  let prev = null;
  for (let k = 0; k < 400; k++) {
    const m = O[k % 7], {deck, deal: d} = P.dayDeal(D(k), m), again = P.dayDeal(D(k), m);
    assert.deepEqual(again.deal, d);
    assert.equal(d.tiles.length, 24); assert.equal(d.tiles.filter(t => t.face === m).length, 4); assert.equal(new Set(d.tiles.map(t => t.face)).size, 6);
    assert.ok(P.cleared(P.run(P.start(d), d.solution.map(([a, b]) => ({t: 'pair', a, b})))));
    const s = P.scheme(d); assert.notEqual(s, prev, deck); prev = s;
  }
});
test('мотив не меняет расстановку: у двух игроков одна схема дня', () => {
  assert.equal(P.scheme(P.dayDeal(D(3), O[1]).deal), P.scheme(P.dayDeal(D(3), O[5]).deal));
});
test('расклад дня: если раздача не вышла или повторила вчерашнюю, берётся другая', () => {
  const real = deck => P.deal(P.parse(P.SILHOUETTES[1].base), 6, P.hashStr(deck), 'base'), usual = P.dayDeal(D(1), 18).deck;
  const next = P.dayDeal(D(1), 18, deck => (deck === usual ? null : real(deck)));
  assert.notEqual(next.deck, usual); assert.ok(next.deck.startsWith('day:1:' + D(1)));
  for (const k of [1, 2]) {
    const sp = P.dayDeal(D(k), 18, deck => (deck.includes('spare') ? real(deck) : null));
    assert.ok(sp.deck.startsWith('day:1:spare')); assert.equal(sp.deal.tiles.filter(t => t.face === 18).length, 4);
    assert.ok(P.cleared(P.run(P.start(sp.deal), sp.deal.solution.map(([a, b]) => ({t: 'pair', a, b})))));
  }
  const spare = k => P.scheme(P.dayDeal(D(k), 18, deck => (deck.includes('spare') ? real(deck) : null)).deal);
  assert.notEqual(spare(1), spare(2));
  /* вчерашние раздачи те же, что сегодняшняя первая */
  const rep = P.dayDeal(D(1), 18, deck => real(deck.includes(D(0)) ? 'day:1:' + D(1) : deck));
  assert.notEqual(rep.deck, 'day:1:' + D(1));
  assert.equal(P.dayDeal(D(1), 18, () => null), null);
});
test('расклад дня прощает ошибки: наугад выходит не меньше половины партий', () => {
  for (let k = 0; k < 120; k++) assert.ok(P.ease(P.dayDeal(D(k), 18).deal) >= .5, D(k));
  assert.ok(Math.abs(P.ease(P.dealMain(4, 'base')) - .078) < 5e-4);
});
test('первая обычная победа даёт ель один раз; вторая в тот же день и на другой день — ничего', () => {
  const a = P.award(P.newPanno(), {id: 'w1', mode: 'main', date: D(0), clean: false});
  assert.equal(a.m, O[0]); assert.equal(a.n, 1); assert.deepEqual(a.p.got, [{m: O[0], date: D(0)}]);
  for (const k of [0, 1, 9]) { const b = P.award(a.p, {id: 'w' + (k + 2), mode: 'main', date: D(k)}); assert.equal(b.m, null); assert.equal(b.p, a.p); }
  assert.equal(P.dayStatus(a.p, D(0)), 'got'); assert.equal(P.dayStatus(a.p, D(1)), 'open'); assert.equal(P.dayMotif(a.p, D(1)), O[1]);
});
test('перезагрузка на экране победы: тот же итог, второго узора нет, даже если наступил новый день', () => {
  const p = first(), a = day(p, 1), b = P.award(P.readPanno(JSON.parse(JSON.stringify(a.p))), {id: 'd1', mode: 'day', m: O[1], date: D(2)});
  assert.equal(b.again, true); assert.equal(b.m, O[1]); assert.equal(b.n, 2); assert.equal(b.p.got.length, 2);
});
test('повтор задачи дня новой попыткой узора не даёт, лучший результат не понижается', () => {
  let p = day(first(), 1, 'd1', true).p;
  const r = P.award(p, {id: 'd1b', mode: 'day', m: O[1], date: D(1), clean: false});
  assert.equal(r.m, null); assert.equal(r.p.got.length, 2); assert.equal(r.p.days[D(1)].c, 1);
  p = day(first(), 1, 'x', false).p; assert.equal(p.days[D(1)].c, 0);
  assert.equal(P.award(p, {id: 'y', mode: 'day', m: O[1], date: D(1), clean: true}).p.days[D(1)].c, 1);
});
test('полночь: вчерашняя партия засчитывается датой завершения и занимает сегодняшний день', () => {
  const a = P.award(first(), {id: 'd1', mode: 'day', m: O[1], date: D(2)});
  assert.deepEqual(a.p.got[1], {m: O[1], date: D(2)}); assert.equal(P.dayStatus(a.p, D(2)), 'got');
  assert.equal(P.award(a.p, {id: 'd2', mode: 'day', m: O[2], date: D(2)}).m, null);
});
test('старая партия с уже полученным мотивом узора не даёт', () => {
  const p = day(first(), 1).p;
  assert.equal(P.award(p, {id: 'old', mode: 'day', m: O[1], date: D(2)}).m, null);
});
test('пропуск двух дней и недели: собранное цело, предлагается следующий недостающий', () => {
  const p = day(first(), 1).p;
  for (const k of [4, 9]) { assert.equal(P.dayStatus(p, D(k)), 'open'); assert.equal(P.dayMotif(p, D(k)), O[2]); assert.equal(day(p, k).p.got.length, 3); }
});
test('семь дней: панно собрано, восьмого узора нет, мотивы дальше чередуются по дате', () => {
  let p = first();
  for (let k = 1; k < 7; k++) { assert.equal(P.dayStatus(p, D(k)), 'open'); p = day(p, k).p; }
  assert.deepEqual(p.got.map(g => g.m), O); assert.equal(P.dayStatus(p, D(6)), 'got'); assert.equal(P.dayStatus(p, D(7)), 'full');
  const r = day(p, 7, 'd7', true);
  assert.equal(r.m, null); assert.equal(r.p.got.length, 7); assert.equal(r.p.days[D(7)].c, 1);
  assert.equal(new Set(Array.from({length: 7}, (_, i) => P.dayMotif(p, D(7 + i)))).size, 7);
});
test('подарок за прежние партии: один раз и занимает сегодняшний день', () => {
  assert.equal(P.dayStatus(P.newPanno(), D(0), true), 'gift'); assert.equal(P.dayStatus(P.newPanno(), D(0), false), 'none');
  const a = P.award(P.newPanno(), {id: 'gift', mode: 'gift', date: D(0)});
  assert.equal(a.m, O[0]); assert.deepEqual(a.p.days, {}); assert.equal(P.dayStatus(a.p, D(0), true), 'got');
  assert.equal(P.award(a.p, {id: 'gift', mode: 'gift', date: D(5)}).p.got.length, 1); assert.equal(P.award(a.p, {id: 'w', mode: 'main', date: D(0)}).m, null);
});
test('последние семь дней: сегодня последним, пропуски пустые', () => {
  let p = first(); p = day(p, 1).p; p = day(p, 4, 'd4', true).p;
  const w = P.week(p, D(5));
  assert.deepEqual(w.map(d => d.date), [-1, 0, 1, 2, 3, 4, 5].map(D));
  assert.deepEqual(w.map(d => +d.win), [0, 1, 1, 0, 0, 1, 0]); assert.deepEqual(w.map(d => +d.clean), [0, 1, 0, 0, 0, 1, 0]);
});
test('запись панно: мусор даёт null или чистится, порядок узоров проверяется', () => {
  for (const o of [null, {}, {v: 2, got: []}, {v: 1, got: 'x'}, {v: 1, got: [{m: 18, date: D(0)}]}, {v: 1, got: [{m: 17, date: 'вчера'}]}, {v: 1, got: [null]}, {v: 1, got: Array(8).fill({m: 17, date: D(0)})}]) assert.equal(P.readPanno(o), null, JSON.stringify(o));
  assert.deepEqual(P.readPanno({v: 1, got: [], days: {x: 1, [D(0)]: {c: 5}}, wins: {a: null, b: {date: D(0), m: 3}}, edge: 'да'}), {v: 1, got: [], days: {[D(0)]: {c: 1}}, wins: {b: {date: D(0), m: null, n: 0, c: 0}}, edge: 1});
  const p = first(); assert.deepEqual(P.readPanno(JSON.parse(JSON.stringify(p))), p);
});

test('испорченная запись панно: верная часть остаётся, выдуманных узоров нет', () => {
  const o = {v: 1, got: [{m: 17, date: D(0)}, {m: 18, date: D(1)}, {m: 19, date: '2026-12-3'}], days: {[D(1)]: {c: 1}}, wins: {}};
  assert.equal(P.readPanno(o), null);
  const p = P.mendPanno(o);
  assert.deepEqual(p.got, [{m: 17, date: D(0)}, {m: 18, date: D(1)}, {m: 19, date: D(1)}]);
  assert.deepEqual(P.readPanno(p), p);
  assert.deepEqual(P.mendPanno({v: 1, got: [{m: 17, date: D(0)}, {m: 19, date: D(1)}]}).got, [{m: 17, date: D(0)}]);
  assert.equal(P.mendPanno({got: [{m: 17, date: 'вчера'}]}).got.length, 1);
  for (const x of [null, 5, 'x', {}, {got: 7}]) assert.equal(P.mendPanno(x), null);
  assert.deepEqual(P.mendPanno({got: [null, {m: 17, date: D(0)}]}).got, []);
});
