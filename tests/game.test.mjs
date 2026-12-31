import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';
import {mk, row} from './helpers.mjs';

const column = faces => faces.map((f, i) => ({x: 0, y: 0, z: faces.length - 1 - i}));   // сверху вниз

test('start: ничего не снято, полка пуста, счётчики нулевые', () => {
  const s = PURE.start(mk([0, 1, 0], row(0, 2, 4)));
  assert.deepEqual(s.gone, [false, false, false]); assert.deepEqual(s.shelf, []); assert.equal(s.cap, 2);
  assert.equal(s.shelved, 0); assert.equal(s.shuffles, 0); assert.equal(s.alive, null); assert.equal(s.prev, null); assert.equal(s.form, 'base');
  assert.equal(PURE.start(mk([0, 0], row(0, 4)), 3).cap, 3);
});
test('pair: снимает свободную пару; повтор на снятых ничего не меняет', () => {
  const s0 = PURE.start(mk([0, 1, 0], row(0, 2, 4)));
  const s1 = PURE.pair(s0, 0, 2);
  assert.deepEqual(s1.gone, [true, false, true]);
  assert.equal(PURE.pair(s1, 0, 2), s1);
  assert.equal(PURE.pair(s0, 0, 1), s0);
});
test('pair: прежнее состояние не меняется, новое помнит прежнее и не наследует вердикт', () => {
  const s0 = {...PURE.start(mk([0, 1, 0], row(0, 2, 4))), alive: 'solved'};
  const s1 = PURE.pair(s0, 0, 2);
  assert.deepEqual(s0.gone, [false, false, false]); assert.equal(s1.prev, s0); assert.equal(s1.alive, null);
  assert.equal(PURE.pair(s0, 0, 0), s0); assert.equal(PURE.pair(s0, 0, 7), s0); assert.equal(PURE.pair(s0, -1, 2), s0);
});
test('shelve: плитка на полке открыта, счётчик растёт, отмена его возвращает', () => {
  const s0 = PURE.start(mk([0, 1, 1, 0], [{x:0,y:0,z:0},{x:0,y:0,z:1},{x:4,y:0,z:0},{x:4,y:0,z:1}]));
  const s1 = PURE.shelve(s0, 1);
  assert.deepEqual(s1.shelf, [1]); assert.equal(s1.shelved, 1); assert.equal(PURE.open(s1, 1), true);
  assert.equal(PURE.undo(s1).shelved, 0); assert.equal(PURE.undo(s1), s0);
});
test('shelve: плитка на полке помечена в gone и никого не держит; пара с полки её убирает', () => {
  const s0 = PURE.start(mk([0, 1, 1, 0], [{x:0,y:0,z:0},{x:0,y:0,z:1},{x:4,y:0,z:0},{x:4,y:0,z:1}]));
  const s1 = PURE.shelve(s0, 1);
  assert.equal(s1.gone[1], true); assert.equal(PURE.open(s1, 0), true); assert.equal(s1.alive, null);
  const s2 = PURE.shelve(s1, 3);                       // на полке 1 (рисунок 1) и 3 (рисунок 0)
  assert.deepEqual(s2.shelf, [1, 3]); assert.equal(PURE.canPair(s2, 3, 0), true);
  const s3 = PURE.pair(s2, 0, 3);
  assert.deepEqual(s3.shelf, [1]); assert.equal(PURE.open(s3, 3), false); assert.equal(s3.shelved, 2);
});
test('shelve: одинаковая с плиткой на полке снимается парой, счётчик не растёт', () => {
  const s = PURE.shelve(PURE.shelve(PURE.start(mk([0, 0], [{x:0,y:0,z:0},{x:0,y:0,z:1}])), 1), 0);
  assert.equal(PURE.cleared(s), true); assert.equal(s.shelved, 1);
});
test('shelve: полная полка и несвободная плитка — состояние прежнее', () => {
  const six = [{x:0,y:0,z:0},{x:4,y:0,z:0},{x:8,y:0,z:0},{x:0,y:4,z:0},{x:4,y:4,z:0},{x:8,y:4,z:0}];
  const s2 = PURE.shelve(PURE.shelve(PURE.start(mk([0, 1, 2, 0, 1, 2], six)), 0), 1);
  assert.deepEqual(s2.shelf, [0, 1]); assert.equal(s2.shelved, 2);
  assert.equal(PURE.shelve(s2, 2), s2);                // полка на два места полна
  assert.equal(PURE.shelve(s2, 0), s2);                // уже на полке
  const r = PURE.start(mk([0, 1, 0], row(0, 2, 4)));
  assert.equal(PURE.shelve(r, 1), r);                  // несвободная
  assert.equal(PURE.shelve(r, 9), r);                  // такой плитки нет
  const s3 = PURE.shelve(PURE.shelve(PURE.shelve(PURE.start(mk([0, 1, 2, 0, 1, 2], six), 3), 0), 1), 2);
  assert.deepEqual(s3.shelf, [0, 1, 2]);               // на три места помещается
});
test('shelve: при полной полке плитка, чья пара на полке, всё равно снимается парой', () => {
  const six = [{x:0,y:0,z:0},{x:4,y:0,z:0},{x:8,y:0,z:0},{x:0,y:4,z:0},{x:4,y:4,z:0},{x:8,y:4,z:0}];
  const s2 = PURE.shelve(PURE.shelve(PURE.start(mk([0, 1, 2, 0, 1, 2], six)), 0), 1);
  const s3 = PURE.shelve(s2, 3);
  assert.deepEqual(s3.shelf, [1]); assert.equal(s3.shelved, 2); assert.equal(s3.gone[3], true);
});
test('undo: в начале расклада возвращает то же состояние', () => {
  const s0 = PURE.start(mk([0, 0], row(0, 4))); assert.equal(PURE.undo(s0), s0);
});
test('pairs: все пары среди открытых плиток, с полкой', () => {
  const s0 = PURE.start(mk([0, 1, 1, 0], [{x:0,y:0,z:0},{x:0,y:0,z:1},{x:4,y:0,z:0},{x:4,y:0,z:1}]));
  assert.deepEqual(PURE.pairs(s0), []);                // сверху лежат разные рисунки
  const s1 = PURE.shelve(s0, 1);                       // открылась плитка 0, её пара 3 сверху
  assert.deepEqual(PURE.pairs(s1), [[0, 3]]);
  const s2 = PURE.shelve(s1, 3);                       // пара 0 теперь на полке, открылась 2 — пара плитки 1 с полки
  assert.deepEqual(PURE.pairs(s2), [[0, 3], [1, 2]]);
  const four = PURE.start(mk([5, 5, 5, 5], [{x:0,y:0,z:0},{x:4,y:0,z:0},{x:8,y:0,z:0},{x:0,y:4,z:0}]));
  assert.equal(PURE.pairs(four).length, 6);
});
test('cleared: все плитки сняты и полка пуста', () => {
  const s0 = PURE.start(mk([0, 0], row(0, 4)));
  assert.equal(PURE.cleared(s0), false); assert.equal(PURE.cleared(PURE.pair(s0, 0, 1)), true);
  assert.equal(PURE.cleared(PURE.shelve(PURE.start(mk([0, 1], row(0, 4))), 0)), false);
});
test('stuck: пар нет и полка полна', () => {
  const s0 = PURE.start(mk([0, 1, 2, 0, 1, 2], column([0, 1, 2, 0, 1, 2])));
  assert.equal(PURE.stuck(s0), false);
  const s1 = PURE.shelve(s0, 0);
  assert.equal(PURE.stuck(s1), false);
  const s2 = PURE.shelve(s1, 1);
  assert.deepEqual(s2.shelf, [0, 1]); assert.equal(PURE.stuck(s2), true);
  assert.equal(PURE.stuck(PURE.undo(s2)), false);
});
test('stuck: пар нет, полка не полна, но в выкладке не осталось свободных плиток; разобранный расклад — не тупик', () => {
  const s = PURE.shelve(PURE.shelve(PURE.start(mk([0, 1], row(0, 4)), 3), 0), 1);
  assert.equal(PURE.stuck(s), true);
  const done = PURE.pair(PURE.start(mk([0, 0], row(0, 4))), 0, 1);
  assert.equal(PURE.stuck(done), false);
});
test('run: применяет ходы и возвращает null на невозможном', () => {
  const s0 = PURE.start(mk([0, 1, 0], row(0, 2, 4)));
  assert.deepEqual(PURE.run(s0, [{t: 'pair', a: 0, b: 2}]).gone, [true, false, true]);
  assert.equal(PURE.run(s0, [{t: 'pair', a: 0, b: 1}]), null);
  assert.equal(PURE.run(s0, []), s0);
  assert.deepEqual(PURE.run(s0, [{t: 'shelf', a: 0}]).shelf, [0]);
  assert.equal(PURE.run(s0, [{t: 'shelf', a: 1}]), null);
  assert.equal(PURE.run(s0, [{t: 'pair', a: 0, b: 2}, {t: 'pair', a: 0, b: 2}]), null);
  for (const bad of [{t: 'jump'}, null, 5, {t: 'pair'}, {t: 'pair', a: '0', b: 2}, {t: 'shelf', a: 1.5}]) assert.equal(PURE.run(s0, [bad]), null);
  assert.equal(PURE.run(s0, 'x'), null);
});
