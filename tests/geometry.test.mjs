import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';
import {row} from './helpers.mjs';

test('hashStr: одинаковая строка — одинаковое число', () => {
  assert.equal(PURE.hashStr('level:1'), PURE.hashStr('level:1'));
  assert.notEqual(PURE.hashStr('level:1'), PURE.hashStr('level:2'));
  assert.ok(Number.isInteger(PURE.hashStr('x')) && PURE.hashStr('x') >= 0);
});
test('rng: повторяется по зерну и лежит в [0,1)', () => {
  const a = PURE.rng(7), b = PURE.rng(7);
  for (let i = 0; i < 100; i++) { const v = a(); assert.equal(v, b()); assert.ok(v >= 0 && v < 1); }
});

test('free: в ряду из трёх свободны крайние', () => {
  const t = row(0, 2, 4), g = [false, false, false];
  assert.deepEqual([0, 1, 2].map(i => PURE.free(t, g, i)), [true, false, true]);
});
test('free: накрытая плитка не свободна, даже на полплитки', () => {
  const t = [{x: 0, y: 0, z: 0}, {x: 1, y: 1, z: 1}], g = [false, false];
  assert.equal(PURE.free(t, g, 0), false);
  assert.equal(PURE.free(t, [false, true], 0), true);
});
test('free: сосед со сдвигом на полплитки по высоте держит край', () => {
  const t = [{x: 2, y: 0, z: 0}, {x: 0, y: 1, z: 0}, {x: 4, y: 1, z: 0}];
  assert.equal(PURE.free(t, [false, false, false], 0), false);
});
test('free: снятая плитка не свободна', () => {
  assert.equal(PURE.free(row(0), [true], 0), false);
});
test('blockers: сверху, иначе оба соседа', () => {
  const t = row(0, 2, 4);
  assert.deepEqual(PURE.blockers(t, [false, false, false], 1).sort(), [0, 2]);
});
test('blockers: если сверху лежит плитка, держит только она; снятые не держат', () => {
  const t = [...row(0, 2, 4), {x: 2, y: 0, z: 1}];
  assert.deepEqual(PURE.blockers(t, [false, false, false, false], 1), [3]);
  assert.deepEqual(PURE.blockers(t, [true, false, false, true], 1), [2]);
});
test('parse и check: годный силуэт без нарушений', () => {
  const L0 = ['#.#...........', ...Array(9).fill('..............')];
  assert.deepEqual(PURE.parse([L0]), [{x: 0, y: 0, z: 0}, {x: 2, y: 0, z: 0}]);
  assert.deepEqual(PURE.check(PURE.parse([L0])), []);
});
test('check: висящая плитка, пересечение, нечётное число', () => {
  assert.ok(PURE.check([{x: 0, y: 0, z: 0}, {x: 3, y: 0, z: 1}]).length > 0);
  assert.ok(PURE.check([{x: 0, y: 0, z: 0}, {x: 1, y: 0, z: 0}]).length > 0);
  assert.ok(PURE.check([{x: 0, y: 0, z: 0}]).length > 0);
});
test('check: плитка за сеткой и слой выше пятого', () => {
  assert.ok(PURE.check([{x: 0, y: 0, z: 0}, {x: 13, y: 0, z: 0}]).length > 0);
  assert.ok(PURE.check([{x: 0, y: 9, z: 0}, {x: 4, y: 0, z: 0}]).length > 0);
  assert.ok(PURE.check([{x: -1, y: 0, z: 0}, {x: 4, y: 0, z: 0}]).length > 0);
  const col = [0, 1, 2, 3, 4, 5].map(z => ({x: 4, y: 4, z}));
  assert.ok(PURE.check(col).some(e => /сло/.test(e)));
  assert.deepEqual(PURE.check(col.slice(0, 4)), []);
});
const full = rows => Array.from({length: rows}, (_, r) => [0, 2, 4, 6, 8, 10, 12].map(x => ({x, y: 2 * r, z: 0}))).flat();
test('bounds: 7 на 5 — это 7,13 на 6,63; 7 на 8 — 7,13 на 10,53', () => {
  const b = PURE.bounds(full(5)), t = PURE.bounds(full(8));
  assert.ok(Math.abs(b.w - 7.13) < 1e-6 && Math.abs(b.h - 6.63) < 1e-6);
  assert.ok(Math.abs(t.w - 7.13) < 1e-6 && Math.abs(t.h - 10.53) < 1e-6);
});
test('check: шестой ряд не годится общей форме, но годится высокой', () => {
  const six = [...full(5), {x: 0, y: 10, z: 0}];           // 36 плиток
  assert.ok(PURE.check(six, 'base').length > 0);
  assert.deepEqual(PURE.check(six, 'tall'), []);
});
test('check: верхний слой у самого края выступает за габарит', () => {
  const edge = [...full(5), {x: 0, y: 0, z: 1}];            // 36 плиток, верхняя сдвинута влево и вверх за край
  assert.ok(PURE.check(edge, 'base').length > 0);
  const inset = [...full(5), {x: 1, y: 1, z: 1}];
  assert.deepEqual(PURE.check(inset, 'base'), []);
});
test('GRID и LIMIT: сетка и габарит двух форм', () => {
  assert.deepEqual(PURE.GRID, {base: {w: 14, h: 10}, tall: {w: 14, h: 16}});
  assert.deepEqual(PURE.LIMIT, {base: {w: 7.13, h: 6.63}, tall: {w: 7.13, h: 10.53}});
});
