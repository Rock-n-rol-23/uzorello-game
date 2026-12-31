// Замечания независимой проверки этапа 3 (на 21ab958): по тесту на каждый исправленный пункт.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE as P} from './pure.mjs';

const win = (o, id, date, p = 300, on) => P.orderWin(o, {id, date, p, on});

test('п. 1, DY-04/DY-07: победа, не попавшая в запись заказов, дописывается по прогрессу один раз', () => {
  const last = {id: 'g1', sc: {total: 300}, marks: [], ord: {part: 1, first: true, date: '2026-12-24', on: '2026-12-24'}};
  const q = P.orderDebt(P.newOrders(), last);
  assert.deepEqual(q.parts, {frame: ['2026-12-24']}); assert.equal(q.n, 1); assert.equal(q.best['2026-12-24'], 300); assert.equal(q.ids.g1.on, '2026-12-24');
  assert.equal(P.orderDebt(q, last), q, 'вторая запись той же победы ничего не добавляет');
  assert.equal(P.orderDebt(q, null), q); assert.equal(P.orderDebt(q, {id: 'x', sc: {total: 5}, marks: []}), q, 'победа не из заказа долгом не считается');
  // запись заказов старее победы: прежние участки на месте, долг добавляет следующий
  const two = P.orderDebt(win(P.newOrders(), 'a', '2026-12-23').o, last);
  assert.deepEqual(two.parts.frame, ['2026-12-23', '2026-12-24']); assert.equal(two.n, 2);
});

test('п. 1 и 9а: счёт даты, перенесённый из прогресса, заказ этой даты выполненным не делает — участок за него положен', () => {
  const o = P.readOrders({old: {'2026-12-24': 200}, n: 3});
  assert.deepEqual(o.best, {}); assert.equal(o.n, 3);
  const v = P.orderView(o, '2026-12-24'); assert.equal(v.won, false); assert.equal(v.reward, 'part');
  const r = win(o, 'g', '2026-12-24', 350);
  assert.equal(r.first, true); assert.equal(r.part, 1); assert.equal(r.prev, 200, 'в звание идёт только разница с прежним счётом даты');
  assert.equal(r.o.n, 3, 'день, уже сосчитанный раньше, второй раз не считается'); assert.deepEqual(r.o.old, {}); assert.equal(r.o.best['2026-12-24'], 350);
  assert.equal(win(P.newOrders(), 'g', '2026-12-24').o.n, 1);
  // перенос и чтение сохраняют прежние даты; дата, выполненная заказом, из прежних уходит
  assert.deepEqual(P.mergeOrders({old: {'2026-12-20': 100}}, {old: {'2026-12-20': 150, '2026-12-21': 90}}).old, {'2026-12-20': 150, '2026-12-21': 90});
  assert.deepEqual(P.readOrders({best: {'2026-12-20': 5}, old: {'2026-12-20': 100}}).old, {});
});

test('п. 2: дни заказов считаются в прогрессе — прибавка новой даты не затирается числом дней прежнего панно', () => {
  let pr = P.newProgress(), o = P.newOrders();
  for (let i = 0; i < 7; i++) {
    const d = P.shiftDay('2026-12-20', i), w = win(o, 'g' + i, d, 300, d); o = w.o;
    pr = P.recordWin(pr, {mode: 'day', n: 0, p: 300, stars: 1, deal: d, date: d, prev: w.prev, newDay: w.first, days: Math.max(o.n, 0), panno: 0, gold: 0, pairs: 12, sec: 100, norm: 100}).pr;
    assert.equal(pr.days, i + 1); assert.equal(!!pr.marks.week, i === 6, 'знак «Неделя у печи» на седьмой дате');
  }
  // прежнее панно дало больше дней, чем заказы: счёт не уменьшается; без поля days прибавка новой даты остаётся
  assert.equal(P.recordWin({...P.newProgress(), days: 4}, {mode: 'day', n: 0, p: 10, stars: 1, deal: '2026-12-20', date: '2026-12-20', prev: 0, newDay: true, days: 0, panno: 0, pairs: 12, sec: 1, norm: 1}).pr.days, 5);
});

test('п. 4, UI-02: запись победы хранит день игрока, в который заказ выполнен', () => {
  const o = win(P.newOrders(), 'g', '2026-12-25', 300, '2026-12-24').o;
  assert.equal(P.readOrders(JSON.parse(JSON.stringify(o))).ids.g.on, '2026-12-24'); assert.equal(P.readOrders({ids: {g: {d: '2026-12-25', on: 'нет'}}}).ids.g.on, undefined);
});

test('п. 5, §15.3: перенос объединяет даты заказов — очки звания и дни пересчитаны по лучшему счёту каждой даты, очки без дат не теряются', () => {
  const side = (list, pts, days, before = 0) => { let o = P.newOrders(); list.forEach(([d, p], i) => { o = win(o, d + i, d, p).o; }); return {pr: {...P.newProgress(), pts, days}, main: null, panno: null, orders: {...o, n: o.n + before}, set: {}}; };
  const here = side([['2026-12-23', 200], ['2026-12-24', 350]], 550, 2), there = side([['2026-12-20', 400]], 400, 1);
  const m = P.importApply(here, there);
  assert.equal(m.orders.n, 3); assert.equal(m.pr.pts, 950, 'очки трёх дат'); assert.equal(m.pr.days, 3);
  assert.deepEqual(P.importApply(m, there).pr.pts, 950, 'повторный перенос ничего не добавляет'); assert.equal(P.importApply(m, there).pr.days, 3);
  assert.equal(P.importApply(there, here).pr.pts, 950, 'порядок не важен');
  // одна и та же дата на двух устройствах: берётся лучший счёт, а не сумма; очки прежнего расклада дня (без дат) — больший остаток
  const a = side([['2026-12-24', 350]], 350 + 50, 4, 3), b = side([['2026-12-24', 500], ['2026-12-25', 100]], 600 + 20, 2), ab = P.importApply(a, b);
  assert.equal(ab.pr.pts, 500 + 100 + 50); assert.equal(ab.orders.n, 3 + 2, 'дни до заказов (три у первого) и две даты заказов'); assert.equal(ab.pr.days, 5);
  // чистый профиль получает всё из строки
  const clean = {pr: P.newProgress(), main: null, panno: null, orders: P.newOrders(), set: {}}, c = P.importApply(clean, b);
  assert.equal(c.pr.pts, 620); assert.equal(c.pr.days, 2);
});

test('п. 5: счёт даты из прежнего расклада дня (prog.day без записи заказов) при переносе считается той же датой, а не лишними очками', () => {
  const here = {pr: {...P.newProgress(), pts: 250, day: {d: '2026-12-23', p: 250}, days: 5}, main: null, panno: null, set: {}};
  const there = {pr: {...P.newProgress(), pts: 300, days: 1}, main: null, panno: null, orders: win(P.newOrders(), 'g', '2026-12-23', 300).o, set: {}};
  const m = P.importApply(here, there);
  assert.equal(m.pr.pts, 300, 'одна дата — лучший счёт'); assert.equal(m.orders.best['2026-12-23'], 300); assert.equal(m.pr.days, 5);
  const lone = P.importApply(here, {pr: P.newProgress(), main: null, panno: null, orders: P.newOrders(), set: {}});
  assert.equal(lone.pr.pts, 250); assert.deepEqual(lone.orders.old, {'2026-12-23': 250}, 'дата остаётся «сыгранной раньше»: заказ за неё ещё можно выполнить');
});
