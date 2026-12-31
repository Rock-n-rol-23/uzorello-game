import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';
import {mk} from './helpers.mjs';

/* столбик сверху вниз: первая плитка лежит на самом верху */
const column = faces => faces.map((f, i) => ({x: 0, y: 0, z: faces.length - 1 - i}));
const ABC = [0, 1, 2, 0, 1, 2];
/* столбики снизу вверх на x = 0, 4, 8, …: друг друга не держат; z в тесте не ограничен */
const stacksDeal = stacks => {
  const pos = [], faces = [];
  stacks.forEach((c, j) => c.forEach((f, z) => { pos.push({x: 4 * j, y: 0, z}); faces.push(f); }));
  return mk(faces, pos);
};
const cols = (...stacks) => PURE.start(stacksDeal(stacks));
/* Ловушка без полки: A снизу под B, B снизу под A и две отдельные A. Верный первый ход — верхняя A с отдельной;
   если снять две отдельные A, сверху остаются B и A, и без полки расклад не разобрать.
   Номера плиток: 0 A (низ первого), 1 B (верх первого), 2 B (низ второго), 3 A (верх второго), 4 A, 5 A. */
const trap = () => PURE.start(stacksDeal([[0, 1], [1, 0], [0], [0]]), 0);
const snap = s => JSON.stringify({gone: s.gone, shelf: s.shelf, faces: s.tiles.map(t => t.face), shelved: s.shelved, shuffles: s.shuffles, alive: s.alive});

test('solve: начальное положение каждого силуэта в каждой форме решается за 20000', () => {
  for (const lv of [1, 2, 3, 4, 5, 6]) for (const form of ['base', 'tall']) {
    if (form === 'tall' && !PURE.hasTall(lv)) continue;
    const st = PURE.start(PURE.dealLevel(lv, form)), r = PURE.solve(st, 20000);
    assert.equal(r.status, 'solved', `уровень ${lv} ${form}`);
    assert.equal(PURE.cleared(PURE.run(st, r.moves)), true, `уровень ${lv} ${form}`);
  }
});
test('solve: уровни 7–40 в обеих формах решаются за 20000, и найденные ходы разбирают расклад', () => {
  for (let lv = 7; lv <= 40; lv++) for (const form of ['base', 'tall']) {
    if (form === 'tall' && !PURE.hasTall(lv)) continue;
    const st = PURE.start(PURE.dealLevel(lv, form)), r = PURE.solve(st, 20000);
    assert.equal(r.status, 'solved', `уровень ${lv} ${form}`);
    assert.equal(PURE.cleared(PURE.run(st, r.moves)), true, `уровень ${lv} ${form}`);
  }
});
test('solve: столбик A,B,C,A,B,C при полке на два места — dead', () => {
  const st = PURE.start(mk(ABC, column(ABC)));
  assert.equal(PURE.solve(st, 20000).status, 'dead');
});
test('solve: тот же столбик при полке на три места решается', () => {
  const st = PURE.start(mk(ABC, column(ABC)), 3), r = PURE.solve(st, 20000);
  assert.equal(r.status, 'solved');
  assert.equal(PURE.cleared(PURE.run(st, r.moves)), true);
});
test('solve: при пределе 1 на большом раскладе — unknown, а не dead', () => {
  for (const form of ['base', 'tall']) assert.equal(PURE.solve(PURE.start(PURE.dealLevel(6, form)), 1).status, 'unknown', form);
});
test('solve: предел 0, отрицательный и не число — unknown, а не зависание и не dead', () => {
  const st = PURE.start(mk(ABC, column(ABC)));
  for (const lim of [0, -5, NaN, undefined, null, 'x']) assert.equal(PURE.solve(st, lim).status, 'unknown', String(lim));
});
test('solve: разобранный расклад решён без ходов при любом пределе', () => {
  let st = PURE.start(mk([0, 0], [{x: 0, y: 0, z: 0}, {x: 4, y: 0, z: 0}]));
  st = PURE.pair(st, 0, 1);
  assert.deepEqual(PURE.solve(st, 0), {status: 'solved', moves: []});
});
test('solve: состояние не меняется', () => {
  const st = PURE.start(PURE.dealLevel(4, 'base')), before = snap(st), prev = st.prev;
  PURE.solve(st, 20000); PURE.solve(PURE.start(mk(ABC, column(ABC))), 20000);
  assert.equal(snap(st), before); assert.equal(st.prev, prev);
});
test('solve: положение посреди расклада с плиткой на полке — ходы разбирают и её', () => {
  let st = PURE.start(PURE.dealLevel(5, 'base'));
  const lone = st.tiles.findIndex((t, i) => PURE.open(st, i));
  st = PURE.shelve(st, lone);
  assert.deepEqual(st.shelf, [lone]);
  const r = PURE.solve(st, 20000);
  assert.equal(r.status, 'solved');
  assert.equal(PURE.cleared(PURE.run(st, r.moves)), true);
});
test('solve: пара с плиткой на полке находится и при полной полке', () => {
  /* столбик сверху вниз A,B,A,B: A и B на полку (полка полна), дальше A и B снимаются парами с полкой */
  const st = PURE.start(mk([0, 1, 0, 1], column([0, 1, 0, 1]))), r = PURE.solve(st, 1000);
  assert.equal(r.status, 'solved');
  assert.equal(PURE.cleared(PURE.run(st, r.moves)), true);
});
test('solve: ловушка без полки — начало решается, после неверной пары dead', () => {
  const s0 = trap();
  assert.equal(PURE.solve(s0, 1000).status, 'solved');
  assert.equal(PURE.solve(PURE.pair(s0, 4, 5), 1000).status, 'dead');
});
test('hint: первый ход разборки; без разборки — любая пара (maybe); без пар — null', () => {
  const s0 = trap(), h = PURE.hint(s0, 1000);
  assert.equal(h.kind, 'mark');
  assert.equal(PURE.cleared(PURE.run(s0, [h.move, ...PURE.solve(PURE.run(s0, [h.move]), 1000).moves])), true);
  /* тупиковый столбик и рядом две одинаковые плитки: разборки нет, но пара есть */
  const dead = PURE.start(stacksDeal([[2, 1, 0, 2, 1, 0], [5], [5]]));
  assert.equal(PURE.solve(dead, 20000).status, 'dead');
  const g = PURE.hint(dead, 20000);
  assert.equal(g.kind, 'maybe');
  assert.equal(g.move.t, 'pair');
  assert.equal(PURE.canPair(dead, g.move.a, g.move.b), true);
  /* предел мал: разборка не найдена, пара всё равно показана */
  const big = PURE.start(PURE.dealLevel(6, 'base')), u = PURE.hint(big, 1);
  assert.equal(u.kind, 'maybe');
  assert.equal(PURE.canPair(big, u.move.a, u.move.b), true);
  /* пар нет совсем */
  assert.equal(PURE.hint(PURE.start(mk(ABC, column(ABC))), 20000), null);
});
test('hint: если разборка начинается с откладывания, подсказка — ход на полку', () => {
  /* столбик сверху вниз A,B,B,A: первый ход разборки — A на полку */
  const st = PURE.start(mk([0, 1, 1, 0], column([0, 1, 1, 0]))), h = PURE.hint(st, 1000);
  assert.deepEqual(h, {move: {t: 'shelf', a: 0}, kind: 'path'});
});
test('retreat: считает отмены до живого положения', () => {
  const s0 = PURE.judge(trap(), 1000);
  assert.equal(s0.alive, 'solved');
  const s1 = PURE.judge(PURE.pair(s0, 4, 5), 1000);
  assert.equal(s1.alive, 'dead');
  assert.equal(PURE.retreat(s1), 1);
  assert.equal(PURE.retreat(s0), 0);
});
test('retreat: предки без вердикта и с unknown пропускаются; живого предка нет — 0', () => {
  const s0 = PURE.judge(trap(), 1000), s1 = PURE.pair(s0, 4, 5);   // s1 без вердикта
  const far = {...s1, alive: 'dead', prev: {...s1, alive: 'unknown', prev: s1}};
  assert.equal(PURE.retreat(far), 3);
  const none = PURE.judge(PURE.start(mk(ABC, column(ABC))), 20000);
  assert.equal(none.alive, 'dead');
  assert.equal(PURE.retreat(none), 0);
});
test('judge: не меняет prev и ходы', () => {
  let st = PURE.start(PURE.dealLevel(3, 'base'));
  const [a, b] = PURE.pairs(st)[0];
  st = PURE.pair(st, a, b);
  const before = snap(st), j = PURE.judge(st, 20000);
  assert.equal(j.prev, st.prev);
  assert.deepEqual(j.gone, st.gone); assert.deepEqual(j.shelf, st.shelf);
  assert.equal(j.tiles, st.tiles);
  assert.equal(j.alive, 'solved');
  assert.equal(snap(st), before);                                  // исходное состояние осталось без вердикта
  assert.equal(PURE.judge(st, 1).alive, 'unknown');
});
test('judge: любой ход сбрасывает вердикт', () => {
  const st = PURE.judge(PURE.start(PURE.dealLevel(1, 'base')), 20000), [a, b] = PURE.pairs(st)[0];
  assert.equal(PURE.pair(st, a, b).alive, null);
});
// полный перебор без отсечений: образец, с которым сверяется решатель
const brute = (st, memo = new Map()) => {
  if (PURE.cleared(st)) return true;
  const k = st.gone.map(Number).join('') + '|' + [...st.shelf].sort((a, b) => a - b).join(',');
  if (memo.has(k)) return memo.get(k);
  let ok = PURE.pairs(st).some(([a, b]) => brute(PURE.pair(st, a, b), memo));
  if (!ok && st.shelf.length < st.cap)
    for (let i = 0; i < st.tiles.length && !ok; i++)
      if (!st.gone[i] && PURE.free(st.tiles, st.gone, i)) ok = brute(PURE.shelve(st, i), memo);
  memo.set(k, ok); return ok;
};
test('solve: разборка через откладывание плитки, чья пара открыта, не теряется', () =>
  assert.equal(PURE.solve(cols([4, 0, 3, 4], [1, 2, 0, 2, 2, 1], [3, 2]), 1e6).status, 'solved'));
test('solve: вердикт совпадает с полным перебором на 2000 случайных малых положений', () => {
  const r = PURE.rng(2026);
  let deadSeen = 0;
  for (let n = 0; n < 2000; n++) {
    const bag = []; for (let i = 0, pairs = 4 + Math.floor(r() * 4); i < pairs; i++) { const f = Math.floor(r() * 6); bag.push(f, f); }
    for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
    const stacks = [[], []]; for (const f of bag) stacks[Math.floor(r() * 2)].push(f);   // два столбика: около восьмой части положений неразбираемы
    const st = cols(...stacks), res = PURE.solve(st, 1e6), want = brute(st);
    assert.equal(res.status, want ? 'solved' : 'dead', 'положение ' + n);
    if (want) assert.equal(PURE.cleared(PURE.run(st, res.moves)), true, 'ходы положения ' + n);
    else deadSeen++;
  }
  assert.ok(deadSeen > 100, 'среди случайных положений есть неразбираемые: ' + deadSeen);
});
test('solve: вердикт совпадает с полным перебором на положениях из трёх столбиков с занятой полкой', () => {
  const r = PURE.rng(7);
  for (let n = 0; n < 400; n++) {
    const bag = []; for (let i = 0, pairs = 4 + Math.floor(r() * 3); i < pairs; i++) { const f = Math.floor(r() * 4); bag.push(f, f); }
    for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
    const stacks = [[], [], []]; for (const f of bag) stacks[Math.floor(r() * 3)].push(f);
    let st = cols(...stacks);
    /* одна плитка уже отложена: решатель начинает с непустой полки */
    const top = st.tiles.findIndex((t, i) => PURE.open(st, i));
    st = PURE.shelve(st, top);
    const res = PURE.solve(st, 1e6), want = brute(st);
    assert.equal(res.status, want ? 'solved' : 'dead', 'положение ' + n);
    if (want) assert.equal(PURE.cleared(PURE.run(st, res.moves)), true, 'ходы положения ' + n);
  }
});
