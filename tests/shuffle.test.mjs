import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';
import {mk, pyramid} from './helpers.mjs';

/* несколько случайных ходов от начала расклада, включая полку */
const wander = s => {
  let st = PURE.start(PURE.deal(pyramid(), 6, s)); const r = PURE.rng(s + 1);
  for (let k = 0; k < 6; k++) {
    const ps = PURE.pairs(st);
    if (ps.length && r() < .7) { const [a, b] = ps[Math.floor(r() * ps.length)]; st = PURE.pair(st, a, b); }
    else { const f = st.tiles.findIndex((t, i) => !st.gone[i] && !st.shelf.includes(i) && PURE.free(st.tiles, st.gone, i)); if (f >= 0) st = PURE.shelve(st, f); }
  }
  return st;
};
test('reshuffle: план разбирает расклад — 300 случайных положений', () => {
  for (let s = 0; s < 300; s++) {
    let st = PURE.start(PURE.deal(pyramid(), 6, s)); const r = PURE.rng(s + 1);
    for (let k = 0; k < 6; k++) {                       // несколько случайных ходов, включая полку
      const ps = PURE.pairs(st);
      if (ps.length && r() < .7) { const [a, b] = ps[Math.floor(r() * ps.length)]; st = PURE.pair(st, a, b); }
      else { const f = st.tiles.findIndex((t, i) => !st.gone[i] && !st.shelf.includes(i) && PURE.free(st.tiles, st.gone, i)); if (f >= 0) st = PURE.shelve(st, f); }
    }
    const {state, plan} = PURE.reshuffle(st, s);
    assert.equal(PURE.cleared(PURE.run(state, plan)), true, 'зерно ' + s);
  }
});
test('reshuffle: набор рисунков и позиции не меняются, полка не тронута, счётчик +1, отмена возвращает', () => {
  let withShelf = 0, changed = 0;
  for (let s = 0; s < 100; s++) {
    const st = wander(s), {state} = PURE.reshuffle(st, s), left = x => x.tiles.filter((t, i) => !x.gone[i]).map(t => t.face).sort((a, b) => a - b);
    assert.deepEqual(left(state), left(st), 'зерно ' + s);
    assert.deepEqual(state.tiles.map(({x, y, z, id}) => ({x, y, z, id})), st.tiles.map(({x, y, z, id}) => ({x, y, z, id})));
    st.tiles.forEach((t, i) => { if (st.gone[i]) assert.equal(state.tiles[i].face, t.face, 'снятые и полка не меняют рисунок'); });
    assert.deepEqual(state.shelf, st.shelf); assert.deepEqual(state.gone, st.gone);
    assert.equal(state.shuffles, st.shuffles + 1); assert.equal(state.shelved, st.shelved); assert.equal(state.alive, null);
    assert.equal(PURE.undo(state), st);
    if (st.shelf.length) withShelf++;
    if (state.tiles.some((t, i) => t.face !== st.tiles[i].face)) changed++;
  }
  assert.ok(withShelf > 10, 'в выборке должны быть положения с плитками на полке');
  assert.ok(changed > 90, 'перемешивание должно менять рисунки');
});
test('reshuffle: одно зерно — один результат; прежнее состояние не меняется', () => {
  const st = wander(7), before = JSON.stringify(st.tiles);
  assert.deepEqual(PURE.reshuffle(st, 3).state.tiles, PURE.reshuffle(st, 3).state.tiles);
  assert.equal(JSON.stringify(st.tiles), before);
});
test('reshuffle: где разборка без полки есть, план обходится без полки', () => {
  for (let s = 0; s < 100; s++) {
    const {plan} = PURE.reshuffle(PURE.start(PURE.deal(pyramid(), 6, s)), s);
    assert.ok(plan.every(m => m.t === 'pair'), 'зерно ' + s);
  }
});
test('reshuffle: две плитки друг на друге и пустая полка — план идёт через полку', () => {
  /* одна пара столбиком: иной раскладки у неё нет — перемешивать нечего (RK-13) */
  const st = PURE.start(mk([0, 0], [{x:0,y:0,z:0},{x:0,y:0,z:1}]));
  assert.deepEqual(PURE.reshuffle(st, 1), {same: true});
  /* столбик из двух пар: новая раскладка другая, и разобрать её можно только через полку */
  const col = PURE.start(mk([0, 0, 1, 1], [0, 1, 2, 3].map(z => ({x: 0, y: 0, z}))));
  let viaShelf = 0;
  for (let seed = 0; seed < 20; seed++) {
    const q = PURE.reshuffle(col, seed);
    if (q.same) continue;
    assert.notDeepEqual(q.state.tiles.map(t => t.face), col.tiles.map(t => t.face));
    assert.equal(PURE.cleared(PURE.run(q.state, q.plan)), true);
    viaShelf += q.plan[0].t === 'shelf';
  }
  assert.ok(viaShelf > 0);
});
test('reshuffle: столбик с плитками на полке — пары к полке находятся первыми', () => {
  const col = [0, 1, 2, 0, 1, 2].map((f, i) => ({x: 0, y: 0, z: 5 - i}));
  const st = PURE.shelve(PURE.shelve(PURE.start(mk([0, 1, 2, 0, 1, 2], col)), 0), 1);   // тупик: на полке A и B
  for (let s = 0; s < 50; s++) {
    const {state, plan} = PURE.reshuffle(st, s);
    assert.equal(PURE.cleared(PURE.run(state, plan)), true, 'зерно ' + s);
  }
});
test('run: ход shuffle меняет рисунки и счётчик; чужие рисунки и неверная длина — null', () => {
  const st = wander(11), {state} = PURE.reshuffle(st, 4), faces = state.tiles.map(t => t.face);
  const again = PURE.run(st, [{t: 'shuffle', faces}]);
  assert.deepEqual(again.tiles.map(t => t.face), faces); assert.equal(again.shuffles, st.shuffles + 1); assert.equal(again.prev, st); assert.equal(again.alive, null);
  assert.equal(PURE.run(st, [{t: 'shuffle', faces: faces.slice(1)}]), null);
  assert.equal(PURE.run(st, [{t: 'shuffle', faces: 'x'}]), null);
  const live = st.gone.findIndex(g => !g), dead = st.gone.findIndex((g, i) => g && !st.shelf.includes(i));
  const other = faces.slice(); other[live] = (other[live] + 1) % 6;
  assert.equal(PURE.run(st, [{t: 'shuffle', faces: other}]), null, 'набор рисунков изменён');
  if (dead >= 0) { const d = faces.slice(); d[dead] = (d[dead] + 1) % 6; assert.equal(PURE.run(st, [{t: 'shuffle', faces: d}]), null, 'изменён рисунок снятой плитки'); }
  if (st.shelf.length) { const d = faces.slice(), i = st.shelf[0], j = live; [d[i], d[j]] = [d[j], d[i]]; if (d[i] !== faces[i]) assert.equal(PURE.run(st, [{t: 'shuffle', faces: d}]), null, 'изменён рисунок плитки на полке'); }
});
