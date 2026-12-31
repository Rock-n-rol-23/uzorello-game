import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE as P} from './pure.mjs';

const row = (y, n) => Array.from({length: n}, (_, i) => ({x: i * 2, y, z: 0}));
const mk = (faces, pos) => ({form: 'base', tiles: pos.map((p, i) => ({...p, face: faces[i]}))});

test('widen: третье место открывается у всей цепочки, прежнее состояние не меняется', () => {
  const s0 = P.start(mk([0, 1, 2, 3, 0, 1, 2, 3], [...row(0, 4), ...row(4, 4)])), s1 = P.shelve(s0, 0), s2 = P.shelve(s1, 1);
  assert.equal(P.shelve(s2, 2), s2, 'полка на два места полна');
  const w = P.widen(s2);
  assert.equal(w.cap, 3); assert.equal(w.prev.cap, 3); assert.equal(w.prev.prev.cap, 3); assert.equal(w.prev.prev.prev, null);
  assert.equal(s2.cap, 2); assert.equal(s2.prev, s1);
  assert.deepEqual(w.shelf, [0, 1]); assert.equal(w.shelved, 2);
  assert.deepEqual(P.shelve(w, 2).shelf, [0, 1, 2]);
  assert.equal(P.widen(w), w, 'второй раз открывать нечего');
});
test('widen: вердикты решателя сбрасываются у всей цепочки', () => {
  const s = P.judge(P.shelve(P.judge(P.start(P.dealLevel(2, 'base')), 3000), P.pairs(P.start(P.dealLevel(2, 'base')))[0][0]), 3000);
  const w = P.widen(s);
  for (let p = w; p; p = p.prev) assert.equal(p.alive, null);
});
test('widen: тупик с полной полкой перестаёт быть тупиком', () => {
  /* столбик: сверху 0, 1, 2, под ними 2, 1, 0 — на двух местах не разобрать, на трёх можно */
  const s = P.start({form: 'base', tiles: [0, 1, 2, 2, 1, 0].map((face, k) => ({x: 0, y: 0, z: 5 - k, face}))});
  const full = P.run(s, [{t: 'shelf', a: 0}, {t: 'shelf', a: 1}]);
  assert.equal(P.stuck(full), true);
  assert.equal(P.stuck(P.widen(full)), false);
  assert.equal(P.solve(full, 3000).status, 'dead');
  assert.equal(P.solve(P.widen(full), 3000).status, 'solved');
});
test('сохранение: третье место переживает перезапуск, запись без него прежняя', () => {
  const s0 = P.start(P.dealLevel(2, 'base'));
  assert.deepEqual(Object.keys(P.pack(2, s0)), ['v', 'lvl', 'form', 'moves']);
  const w = P.widen(s0), free = w.tiles.map((_, i) => i).filter(i => P.open(w, i)), seen = new Set(), pick = [];
  for (const i of free) if (!seen.has(w.tiles[i].face) && pick.length < 3) { seen.add(w.tiles[i].face); pick.push(i); }
  const s = P.run(w, pick.map(a => ({t: 'shelf', a})));
  const back = P.unpack(JSON.parse(JSON.stringify(P.pack(2, s))));
  assert.equal(back.state.cap, 3); assert.deepEqual(back.state.shelf, pick);
});
test('сохранение: чужое число мест читается как два', () => {
  for (const cap of [99, -1, '3', null, 2.5]) assert.equal(P.unpack({v: 1, lvl: 2, form: 'base', moves: [], cap}).state.cap, 2);
});
