import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE as P} from './pure.mjs';

const K = P.KEY, js = v => JSON.parse(JSON.stringify(v));
const mk = (tiles, cap = 2) => P.start({form: 'base', tiles: tiles.map((t, id) => ({id, z: 0, y: 0, ...t}))}, cap);
const fxLevels = (from, to) => Array.from({length: to - from + 1}, (_, i) => from + i).flatMap(n => P.mapLevel(n).variants.map(v => ({n, v, parts: P.dealParts(n, v.form, {pool: P.poolAt(n), fx: true})})));
const solutionOf = (n, v, i) => { const [len, , first] = P.mapSize(); return P.dealMap(v.list[i], v.form, n - first < len ? '' : String(n)).solution; };

test('замок: плитка под замком закрыта, пока не снята пара золотых ключей; ключ на полке замок не открывает; отмена запирает снова', () => {
  const s = mk([{x: 0, face: K}, {x: 4, face: 5, lock: 1}, {x: 8, face: 5}, {x: 12, face: K}]);
  assert.equal(P.free(s.tiles, s.gone, 1), false); assert.equal(P.why(s, 1), 'lock'); assert.deepEqual(P.blockers(s.tiles, s.gone, 1), [0, 3]);
  assert.equal(P.canPair(s, 1, 2), false); assert.equal(P.pair(s, 1, 2), s); assert.equal(P.shelve(s, 1), s);
  const one = P.shelve(s, 0);
  assert.deepEqual(one.shelf, [0]); assert.equal(P.open(one, 1), false, 'один ключ на полке — замок закрыт'); assert.deepEqual(P.blockers(one.tiles, one.gone, 1), [3]);
  const open = P.pair(one, 3, 0);
  assert.equal(P.open(open, 1), true); assert.equal(P.why(open, 1), null); assert.equal(P.canPair(open, 1, 2), true);
  assert.equal(P.open(P.undo(open), 1), false, 'отмена возвращает замок');
  assert.ok(P.cleared(P.pair(open, 1, 2)));
});

test('мороз: плитка оттаивает, когда снята или отложена любая плитка рядом с ней — сбоку, сверху по полю или лежащая на ней', () => {
  const s = mk([{x: 0, face: 1}, {x: 2, face: 2, ice: 1}, {x: 8, face: 1}, {x: 12, face: 2}]);
  assert.equal(P.frozen(s.tiles, s.gone, 1), true); assert.equal(P.open(s, 1), false); assert.equal(P.why(s, 1), 'ice'); assert.deepEqual(P.blockers(s.tiles, s.gone, 1), [0]);
  const far = P.shelve(s, 3);
  assert.equal(P.open(far, 1), false, 'плитка поодаль не греет');
  const near = P.pair(s, 0, 2);
  assert.equal(P.open(near, 1), true); assert.equal(P.frozen(near.tiles, near.gone, 1), false);
  assert.equal(P.open(P.shelve(s, 0), 1), true, 'отложенная на полку соседка тоже убрана с поля');
  assert.equal(P.touch({x: 2, y: 2, z: 0}, {x: 2, y: 0, z: 0}), true); assert.equal(P.touch({x: 2, y: 2, z: 0}, {x: 4, y: 4, z: 0}), false, 'углом не касаются');
  assert.equal(P.touch({x: 2, y: 2, z: 0}, {x: 3, y: 3, z: 1}), true); assert.equal(P.touch({x: 2, y: 2, z: 1}, {x: 2, y: 2, z: 0}), false, 'плитка под ней не считается');
  const top = mk([{x: 0, face: 1, ice: 1}, {x: 0, z: 1, face: 2}, {x: 6, face: 2}, {x: 10, face: 1}]);
  assert.equal(P.why(top, 0), 'top'); assert.equal(P.open(P.pair(top, 1, 2), 0), true);
});

test('решатель знает замки и мороз: ключ под запертой плиткой — тупик, обычный расклад с ними разбирается и ходы его проходят', () => {
  const dead = mk([{x: 0, face: K}, {x: 0, z: 1, face: 5, lock: 1}, {x: 6, face: K}, {x: 10, face: 5}]);
  assert.equal(P.solve(dead, 5000).status, 'dead'); assert.equal(P.stuck(P.shelve(P.shelve(dead, 2), 3)), true);
  const ok = mk([{x: 0, face: K}, {x: 2, face: 5, lock: 1}, {x: 4, face: 7, ice: 1}, {x: 6, face: 5}, {x: 8, face: 7}, {x: 10, face: K}]), r = P.solve(ok, 5000);
  assert.equal(r.status, 'solved'); assert.ok(P.cleared(P.run(ok, r.moves)));
  assert.equal(P.hint(ok, 3000).move.t, 'pair'); assert.deepEqual([P.hint(ok, 3000).move.a, P.hint(ok, 3000).move.b].sort((a, b) => a - b), [0, 5]);
});

test('особые плитки в кампании: замки с №4, мороз с №13, на трудных раскладах и в обучении их нет; №1–90 во всех формах и полях годны и разбираются одними парами', () => {
  assert.deepEqual(P.FX_FROM, {lock: 4, ice: 13});
  for (const n of [1, 2, 3]) assert.deepEqual(P.fxPlan(n), {lock: 0, ice: 0});
  assert.ok(P.fxPlan(4).lock > 0 && P.fxPlan(5).lock > 0 && !P.fxPlan(4).ice); assert.ok(P.fxPlan(13).ice > 0 && !P.fxPlan(12).ice);
  let withLock = 0, withIce = 0, gap = 0, last = 3;
  for (const {n, v, parts} of fxLevels(1, 90)) {
    const L = P.mapLevel(n), want = P.fxPlan(n, parts.length);
    parts.forEach((q, i) => {
      assert.ok(P.goodPart(q), `№${n} ${v.form} поле ${i}`);
      const lk = q.lk || [], ic = q.ic || [], plain = L.old || L.hard;
      assert.equal(lk.length, plain ? 0 : want.lock, `замков на №${n}`); assert.ok(ic.length <= (plain ? 0 : want.ice)); if (!plain && want.ice) assert.ok(ic.length >= 1, `мороз на №${n}`);
      assert.equal(/:x1$/.test(q.deck), !plain && !!(want.lock || want.ice));
      assert.equal(q.faces.filter(f => f === K).length, lk.length ? 2 : 0);
      if (plain) return;
      const s = P.startPart(q, 2), end = P.run({...s, cap: 0}, solutionOf(n, v, i).map(([a, b]) => ({t: 'pair', a, b})));
      assert.ok(end && P.cleared(end), `№${n} ${v.form} поле ${i}: записанное решение проходит без полки`);
      for (const id of ic) assert.equal(P.frozen(s.tiles, s.gone, id), true);
      for (const id of lk) assert.equal(P.open(s, id), false);
      assert.ok(P.pairs(s).length >= 1, `№${n}: первый ход есть`);
    });
    if (n <= 60 && v.form === P.mapLevel(n).variants[0].form) { if (parts.some(q => q.lk)) withLock++; if (parts.some(q => q.ic)) withIce++; if (parts.some(q => q.lk || q.ic)) { gap = Math.max(gap, n - last); last = n; } }
  }
  assert.ok(withLock >= 30 && withIce >= 20, `раскладов с замками ${withLock}, с морозом ${withIce}`); assert.ok(gap <= 2, 'без особых плиток подряд не больше одного расклада');
  const q4 = P.dealParts(4, 'base', {pool: 0, fx: true})[0], s4 = P.startPart(q4, 2), keys = s4.tiles.filter(t => t.face === K).map(t => t.id);
  assert.ok(P.canPair(s4, keys[0], keys[1]), 'на №4 пара ключей открыта с первого хода');
  assert.deepEqual(js(P.dealParts(4, 'base', {pool: 0, fx: true})), js(P.dealParts(4, 'base', {pool: 0, fx: true})), 'раздача повторяется');
  assert.deepEqual(P.dealParts(4, 'base', {pool: 0})[0].lk, undefined, 'без fx раздача прежняя');
});

test('перемешивание с особыми плитками: план разбирает поле, ключ не попадает под замок, замки и мороз остаются на своих плитках', () => {
  let done = 0;
  for (const {n, parts} of fxLevels(4, 40).filter((_, i) => i % 3 === 0)) for (const q of parts) {
    if (!q.lk && !q.ic) continue;
    const r = P.rng(P.hashStr('mix' + q.deck));
    let s = P.startPart(q, 2);
    for (let k = 0; k < 6; k++) { const ps = P.pairs(s); if (!ps.length) break; const [a, b] = ps[Math.floor(r() * ps.length)]; s = P.pair(s, a, b); if (k % 2) continue;
      const mix = P.reshuffle(s, 1000 + k);
      if (!mix || mix.same) continue;
      const end = P.run(mix.state, mix.plan);
      assert.ok(end && P.cleared(end), `№${n}: план перемешивания`);
      assert.deepEqual(P.fxOf(mix.state.tiles), P.fxOf(s.tiles));
      assert.ok(!mix.state.tiles.some((t, i) => t.lock && t.face === K && !mix.state.gone[i]), 'ключ под замком');
      assert.equal(mix.state.tiles.filter((t, i) => t.face === K && !mix.state.gone[i]).length, s.tiles.filter((t, i) => t.face === K && !s.gone[i]).length);
      done++;
    }
  }
  assert.ok(done > 30, 'перемешиваний проверено: ' + done);
});

test('запись партии хранит особые плитки; запись без них (прежняя сборка) читается как раньше; испорченные отметки не читаются', () => {
  const q = P.dealParts(16, P.mapLevel(16).variants[0].form, {pool: P.poolAt(16), fx: true})[0], q5 = P.dealParts(5, 'base', {pool: 0, fx: true})[0];
  for (const part of [q, q5]) {
    const c = {mode: 'main', id: 'g1', deck: part.deck, sil: part.sil, lvl: part === q ? 16 : 5, rv: P.RULES_V, av: P.ART_V};
    let s = P.startPart(part, 2); for (let k = 0; k < 5; k++) { const [a, b] = P.pairs(s)[0]; s = P.pair(s, a, b); }
    const rec = js(P.packGame(c, s)), back = P.restoreGame(rec);
    assert.deepEqual(rec.lk, part.lk); assert.deepEqual(rec.ic, part.ic); assert.equal(rec.av, 5);
    assert.ok(back); assert.deepEqual(back.state.gone, s.gone); assert.deepEqual(P.fxOf(back.state.tiles), P.fxOf(s.tiles)); assert.deepEqual(js(P.packGame(back.c, back.state)), rec);
    if (part.lk) {
      assert.equal(P.restoreGame({...rec, lk: undefined}), null, 'ключи без замков');
      assert.equal(P.restoreGame({...rec, lk: [rec.faces.indexOf(K)]}), null, 'замок на ключе');
      assert.equal(P.restoreGame({...rec, lk: [3, 3]}), null); assert.equal(P.restoreGame({...rec, lk: [-1]}), null); assert.equal(P.restoreGame({...rec, lk: 'x'}), null);
    }
  }
  const old = P.dealParts(5, 'base', {pool: 0})[0], c = {mode: 'main', id: 'g0', deck: old.deck, sil: old.sil, lvl: 5, rv: 4, av: 4};
  let s = P.startPart(old, 2); for (let k = 0; k < 4; k++) { const [a, b] = P.pairs(s)[0]; s = P.pair(s, a, b); }
  const rec = js(P.packGame(c, s)), back = P.restoreGame(rec);
  assert.equal('lk' in rec, false); assert.equal('ic' in rec, false); assert.equal(rec.av, 4); assert.equal(rec.deck, 'm3:4:base:15:26');
  assert.ok(back && !back.state.tiles.some(t => t.lock || t.ice)); assert.deepEqual(back.state.gone, s.gone); assert.equal(P.artOf(back.c), 4);
  const two = P.dealParts(12, 'base', {pool: P.poolAt(12), fx: true}), m = {i: 0, list: two, res: []}, c2 = {mode: 'main', id: 'g2', deck: two[0].deck, sil: two[0].sil, lvl: 12, rv: P.RULES_V, av: P.ART_V, multi: m};
  const r2 = P.restoreGame(js(P.packGame(c2, P.startPart(two[0], 2))));
  assert.ok(r2 && r2.c.multi, 'расклад из двух полей читается'); assert.deepEqual(r2.c.multi.list.map(x => x.lk), two.map(x => x.lk));
});

test('слова и доступные названия: золотой ключ и состояния «под замком», «замёрзшая» есть на трёх языках', () => {
  for (const l of ['ru', 'en', 'pt']) {
    assert.ok(P.WORDS[l][K] && P.WORDS[l][K][0]);
    for (const st of ['lock', 'ice', 'free', 'top', 'side', 'shelf']) assert.ok(!/undefined/.test(P.say(l, 'tile', {a: K, st})), l + ' ' + st);
    for (const k of ['lock', 'ice', 'fxLockT', 'fxIceT', 'fxLockA', 'fxIceA', 'gotIt']) assert.ok(P.TXT[l][k], l + ' ' + k);
  }
  assert.equal(P.FAMILY.length, P.FACES);
});
