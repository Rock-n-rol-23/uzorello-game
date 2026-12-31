import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';
import {pyramid, slab} from './helpers.mjs';

test('заготовки тестов: пирамида и плита — годные силуэты', () => {
  assert.deepEqual(PURE.check(pyramid()), []);
  assert.deepEqual(PURE.check(slab()), []);
});
const replay = d => { const g = d.tiles.map(() => false);
  for (const [a, b] of d.solution) {
    if (!PURE.free(d.tiles, g, a) || !PURE.free(d.tiles, g, b) || d.tiles[a].face !== d.tiles[b].face) return false;
    g[a] = g[b] = true; }
  return g.every(Boolean); };
const faces = d => d.tiles.map(t => t.face).sort((a, b) => a - b);
test('deal: записанная разборка разбирает расклад, 1000 зёрен', () => {
  for (let s = 0; s < 1000; s++) { const d = PURE.deal(pyramid(), 6, s); assert.ok(d, 'зерно ' + s); assert.ok(replay(d), 'зерно ' + s); }
});
test('deal: каждый рисунок встречается чётное число раз и не больше kinds разных', () => {
  const d = PURE.deal(pyramid(), 6, 1), n = {};
  for (const t of d.tiles) n[t.face] = (n[t.face] || 0) + 1;
  assert.ok(Object.values(n).every(v => v % 2 === 0)); assert.ok(Object.keys(n).length <= 6);
});
test('deal: одно зерно — один расклад; форма записана в расклад', () => {
  assert.deepEqual(PURE.deal(pyramid(), 6, 5), PURE.deal(pyramid(), 6, 5));
  assert.equal(PURE.deal(pyramid(), 6, 5).form, 'base');
  assert.equal(PURE.deal(pyramid(), 6, 5, 'tall').form, 'tall');
});
test('deal: набор пар не зависит от позиций — у пирамиды и плиты из 20 плиток он один', () => {
  for (let s = 0; s < 50; s++) assert.deepEqual(faces(PURE.deal(pyramid(), 6, s)), faces(PURE.deal(slab(), 6, s)), 'зерно ' + s);
});
test('deal: столбик из двух плиток без полки не раздать', () =>
  assert.equal(PURE.deal([{x: 0, y: 0, z: 0}, {x: 0, y: 0, z: 1}], 1, 1), null));
test('deal: плитки расклада — позиции с номером и рисунком, рисунки в пределах kinds', () => {
  const pos = pyramid(), d = PURE.deal(pos, 6, 3);
  d.tiles.forEach((t, i) => { assert.equal(t.id, i); assert.deepEqual({x: t.x, y: t.y, z: t.z}, pos[i]); assert.ok(Number.isInteger(t.face) && t.face >= 0 && t.face < 6); });
  assert.equal(d.solution.length, 10);
});
test('deal: разные зёрна дают разные расклады', () => {
  const seen = new Set(); for (let s = 0; s < 20; s++) seen.add(PURE.deal(pyramid(), 6, s).tiles.map(t => t.face).join(''));
  assert.ok(seen.size > 15);
});
test('deal: нечётное число позиций не раздать', () => assert.equal(PURE.deal([{x: 0, y: 0, z: 0}], 1, 1), null));
test('deal: число рисунков не целое или меньше одного — null', () => {
  for (const k of [0, -1, 2.5, NaN]) assert.equal(PURE.deal(slab(), k, 1), null);
});
