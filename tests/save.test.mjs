import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';

const faces = s => s.tiles.map(t => t.face);
const firstFree = s => s.tiles.findIndex((t, i) => !s.gone[i] && PURE.free(s.tiles, s.gone, i));

test('pack и unpack: положение восстанавливается после ходов и перемешивания, в обеих формах', () => {
  for (const form of ['base', 'tall']) {
    let st = PURE.start(PURE.dealLevel(6, form));
    const [a, b] = PURE.pairs(st)[0]; st = PURE.pair(st, a, b); st = PURE.reshuffle(st, 9).state;
    const back = PURE.unpack(JSON.parse(JSON.stringify(PURE.pack(6, st))));
    assert.equal(back.lvl, 6); assert.equal(back.state.form, form); assert.deepEqual(back.state.gone, st.gone);
    assert.deepEqual(back.state.tiles.map(t => t.face), st.tiles.map(t => t.face));
    assert.equal(back.state.shuffles, 1);
  }
});
test('unpack: мусор и невозможные ходы дают null', () => {
  const ok = {v: 1, lvl: 1, form: 'base', moves: []};
  assert.ok(PURE.unpack(ok));
  for (const bad of [null, 5, 'x', {}, {...ok, v: 2}, {...ok, lvl: 0}, {...ok, lvl: 1.5}, {...ok, form: 'wide'}, {v: 1, lvl: 1, moves: []},
    {...ok, form: 'tall'},                                   // у первого уровня высокой формы нет
    {...ok, moves: [{t: 'pair', a: 0, b: 999}]}, {...ok, moves: 'x'}, {...ok, moves: [{t: 'shuffle', faces: [1]}]}])
    assert.equal(PURE.unpack(bad), null);
});
test('unpack: номер уровня — только целое число от 1, не строка и не бесконечность', () => {
  const ok = {v: 1, lvl: 1, form: 'base', moves: []};
  for (const lvl of ['1', -3, NaN, Infinity, null, undefined, true, [1], 2 ** 53])
    assert.equal(PURE.unpack({...ok, lvl}), null, String(lvl));
  for (const bad of [undefined, [], [ok], {...ok, v: '1'}, {...ok, moves: [null]}, {...ok, moves: [5]}, {...ok, moves: [{t: 'jump'}]}, {...ok, moves: [{t: 'pair'}]},
    {...ok, moves: [{t: 'shelf', a: -1}]}, {...ok, moves: [{t: 'shelf', a: '0'}]}, {...ok, moves: {length: 1}}])
    assert.equal(PURE.unpack(bad), null, JSON.stringify(bad));
});
test('moves: записывает пары, откладывания, пару с плиткой полки и перемешивание в порядке ходов', () => {
  let st = PURE.start(PURE.dealLevel(6, 'base'));
  const lone = firstFree(st);
  st = PURE.shelve(st, lone);                                              // на полку
  const [a, b] = PURE.pairs(st).find(p => !p.includes(lone)); st = PURE.pair(st, a, b);   // пара в выкладке
  st = PURE.reshuffle(st, 3).state;                                        // перемешивание
  const other = firstFree(st);
  st = PURE.shelve(st, other);                                             // вторая плитка на полку либо пара с первой
  const m = PURE.moves(st);
  assert.equal(m.length, 4);
  assert.deepEqual(m[0], {t: 'shelf', a: lone});
  assert.equal(m[1].t, 'pair'); assert.deepEqual([m[1].a, m[1].b].sort((x, y) => x - y), [a, b].sort((x, y) => x - y));
  assert.equal(m[2].t, 'shuffle'); assert.equal(m[2].faces.length, st.tiles.length);
  const again = PURE.run(PURE.start(PURE.dealLevel(6, 'base')), m);
  assert.deepEqual(again.gone, st.gone); assert.deepEqual(again.shelf, st.shelf); assert.deepEqual(faces(again), faces(st));
  assert.equal(again.shelved, st.shelved); assert.equal(again.shuffles, st.shuffles);
  assert.deepEqual(PURE.moves(PURE.start(PURE.dealLevel(1, 'base'))), []);
});
test('moves: пара свободной плитки с плиткой на полке записывается парой и проигрывается', () => {
  let st = PURE.start(PURE.dealLevel(2, 'base'));
  const [a, b] = PURE.pairs(st)[0];
  st = PURE.shelve(st, a); st = PURE.shelve(st, b);                         // вторая снимается парой с полкой
  assert.deepEqual(st.shelf, []);
  const m = PURE.moves(st);
  assert.equal(m.length, 2); assert.deepEqual(m[0], {t: 'shelf', a}); assert.equal(m[1].t, 'pair');
  assert.deepEqual(PURE.run(PURE.start(PURE.dealLevel(2, 'base')), m).gone, st.gone);
});
test('pack и unpack: целая партия по записи разборки, запись переживает JSON', () => {
  for (const lvl of [1, 4, 6, 17]) {
    const d = PURE.dealLevel(lvl, 'base');
    let st = PURE.start(d);
    for (const [a, b] of d.solution.slice(0, Math.ceil(d.solution.length / 2))) st = PURE.pair(st, a, b);
    const saved = JSON.parse(JSON.stringify(PURE.pack(lvl, st)));
    assert.deepEqual(Object.keys(saved).sort(), ['form', 'lvl', 'moves', 'v']);
    const back = PURE.unpack(saved);
    assert.equal(back.lvl, lvl); assert.deepEqual(back.state.gone, st.gone); assert.deepEqual(back.state.shelf, st.shelf);
    /* отмена после восстановления работает: цепочка prev восстановлена */
    assert.deepEqual(PURE.undo(back.state).gone, st.prev.gone);
  }
});
test('unpack: рисунки перемешивания должны быть перестановкой оставшихся; чужой рисунок — null', () => {
  let st = PURE.start(PURE.dealLevel(3, 'base'));
  st = PURE.reshuffle(st, 5).state;
  const saved = JSON.parse(JSON.stringify(PURE.pack(3, st)));
  assert.ok(PURE.unpack(saved));
  const bad = JSON.parse(JSON.stringify(saved)); bad.moves[0].faces[0] = 23 - bad.moves[0].faces[0];   // другой рисунок: набор оставшихся уже не тот
  assert.equal(PURE.unpack(bad), null);
});
