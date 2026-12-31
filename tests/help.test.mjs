/* Помощь на поле: счётчик, причины, подсказка, урок полки (разделы 02–04 ТЗ) */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE as P} from './pure.mjs';
const pr = l => l.map(([a, b]) => ({t: 'pair', a, b}));
const LIM = 20000;
const deal2 = () => P.run(P.start(P.dealLevel(2, 'base')), pr([[5, 6], [4, 7], [11, 12], [10, 23], [19, 21], [3, 9]]));

test('счётчик пар: полка, перемешивание и третье место его не меняют, пара убавляет на одну, отмена возвращает', () => {
  const s = P.start(P.dealLevel(1, 'base'));
  assert.equal(P.leftPairs(s), 6);
  const [a, b] = P.pairs(s)[0], q = P.pair(s, a, b);
  assert.equal(P.leftPairs(q), 5); assert.equal(P.leftPairs(P.undo(q)), 6);
  const h = P.shelve(s, a);
  assert.equal(P.leftPairs(h), 6); assert.equal(P.leftPairs(P.widen(h)), 6); assert.equal(P.leftPairs(P.reshuffle(h, 5).state), 6);
});
test('почему закрыта: сначала верхний слой, потом края; у открытой и снятой причины нет', () => {
  for (const n of [1, 2, 3, 4, 5, 6]) {
    const s = P.start(P.dealLevel(n, 'base'));
    s.tiles.forEach((t, i) => {
      const up = s.tiles.some(q => q.z === t.z + 1 && Math.abs(q.x - t.x) < 2 && Math.abs(q.y - t.y) < 2);
      assert.equal(P.why(s, i), P.open(s, i) ? null : up ? 'top' : 'side');
    });
  }
  const s = P.start(P.dealLevel(1, 'base')), [a, b] = P.pairs(s)[0];
  assert.equal(P.why(P.pair(s, a, b), a), null); assert.equal(P.why(s, 99), null);
});
test('№1: начать можно с ключей, тюльпанов и ромашек; после тюльпанов и ромашек открываются два ключа', () => {
  const s = P.start(P.dealLevel(1, 'base'));
  assert.deepEqual(P.pairs(s).map(([a]) => s.tiles[a].face).sort(), [0, 1, 2]);
  const q1 = P.pair(s, 4, 10), q2 = P.pair(q1, 5, 11), f = [...P.fresh(s, q1), ...P.fresh(q1, q2)];
  assert.deepEqual(f.map(i => s.tiles[i].face), [1, 1]);
});
test('открылось: только плитки поля, которые были закрыты; если ничего не открылось, список пуст', () => {
  for (const n of [2, 3, 4]) {
    let s = P.start(P.dealLevel(n, 'base'));
    for (const [a, b] of P.dealLevel(n, 'base').solution) {
      const q = P.pair(s, a, b), f = P.fresh(s, q);
      assert.deepEqual(f, q.tiles.map(t => t.id).filter(i => !q.gone[i] && P.open(q, i) && !P.open(s, i)));
      s = q;
    }
  }
  const s = P.start(P.dealLevel(1, 'base'));
  assert.deepEqual(P.fresh(s, s), []);
});
test('№2 из ТЗ: 12 плиток, пар нет; отложить ключ 0, открывается рыба, партия доигрывается', () => {
  const s = deal2();
  assert.equal(s.gone.filter(g => !g).length, 12); assert.equal(P.pairs(s).length, 0);
  assert.deepEqual(s.tiles.filter((t, i) => P.open(s, i)).map(t => t.id), [0, 13, 17, 22]);
  const p = P.shelfPlan(s, LIM);
  assert.deepEqual(p, {a: 0, pair: [1, 22], open: 1, sure: true}); assert.equal(P.where(s, 0), 'tl');
  assert.equal(P.say('ru', 'shelf', {a: 1, at: 'tl', b: 4}), 'Отложите верхнюю левую ложку на полку. Откроется вторая рыба.');
  let q = P.shelve(s, 0);
  assert.equal(P.leftPairs(q), 6);
  q = P.pair(q, 1, 22); assert.equal(P.leftPairs(q), 5);
  q = P.run(q, [...pr([[18, 20], [2, 8]]), {t: 'shelf', a: 13}, ...pr([[14, 17], [15, 13], [16, 0]])]);
  assert.ok(P.cleared(q));
});
test('урок полки: обещанная пара правда появляется и расклад после неё разбирается; пары есть или полка полна — плана нет', () => {
  assert.equal(P.shelfPlan(P.start(P.dealLevel(2, 'base')), LIM), null);
  let seen = 0;
  for (let n = 2; n <= 12; n++) {
    const r = P.rng(n);
    for (let k = 0; k < 12; k++) {
      let s = P.start(P.dealLevel(n, 'base'));
      for (let p; (p = P.pairs(s)).length;) s = P.pair(s, ...p[Math.floor(r() * p.length)]);
      if (P.cleared(s)) continue;
      const p = P.shelfPlan(s, LIM), st = P.solve(s, LIM).status;
      if (st === 'dead') { assert.equal(p, null); continue; }
      assert.ok(P.open(s, p.a)); assert.equal(P.shelve(s, p.a).shelf.length, s.shelf.length + 1);
      if (!p.pair) continue;
      seen++;
      const q = P.shelve(s, p.a);
      assert.ok(P.canPair(q, ...p.pair)); assert.equal(P.solve(q, LIM).status, 'solved');
      if (p.open != null) assert.ok(!P.open(s, p.open) && P.open(q, p.open));
    }
  }
  assert.ok(seen > 20, 'случаев с обещанной парой: ' + seen);
});
test('непроверенное решение: обещания пары нет', () => {
  const p = P.shelfPlan(deal2(), 1);
  assert.equal(p.pair, null); assert.equal(p.sure, false);
});
test('№3 из ТЗ: после трёх пар совет не (29, 34), а путь без полки', () => {
  const s = P.run(P.start(P.dealLevel(3, 'base')), pr([[4, 33], [3, 11], [12, 19]])), h = P.hint(s, 3000);
  assert.equal(h.kind, 'mark'); assert.ok([[29, 35], [34, 35]].some(([a, b]) => h.move.a === a && h.move.b === b), JSON.stringify(h.move));
  const q = P.pair(s, 29, 35);
  assert.ok(P.canPair(q, 32, 34)); assert.equal(P.solve({...P.pair(q, 32, 34), cap: 0}, LIM).status, 'solved');
});
test('подсказки ведут к отметке: если слушать их с начала, первые двенадцать раскладов разбираются без полки', () => {
  for (const form of ['base', 'tall']) for (let n = 1; n <= 12; n++) {
    if (form === 'tall' && !P.hasTall(n)) continue;
    let s = P.start(P.dealLevel(n, form)), mark = true;
    for (let k = 0; k < 60 && !P.cleared(s); k++) { const h = P.hint(s, LIM); if (h.kind !== 'mark') mark = false; s = P.run(s, [h.move]); }
    assert.ok(P.cleared(s), form + n); if (mark) assert.equal(s.shelved + s.shuffles, 0, form + n);
    if (form === 'base') assert.ok(mark, form + n);
  }
});
test('виды совета: после полки — путь к победе, при исчерпанном пределе — возможный ход; положение не меняется', () => {
  const s = P.start(P.dealLevel(4, 'base')), i = s.tiles.findIndex((t, k) => P.open(s, k)), q = P.shelve(s, i), was = JSON.stringify({...q, prev: null});
  assert.equal(P.hint(q, LIM).kind, 'path'); assert.equal(JSON.stringify({...q, prev: null}), was);
  assert.equal(P.hint(s, 1).kind, 'maybe');
});
test('верхняя плитка накрывает такую же: только при трёх открытых и настоящем совпадении', () => {
  let n = 0;
  for (let l = 1; l <= 40; l++) {
    let s = P.start(P.dealLevel(l, 'base'));
    for (const [a, b] of P.dealLevel(l, 'base').solution) {
      for (const f of new Set(s.tiles.map(t => t.face))) {
        const i = P.coverTwin(s, f);
        if (i == null) continue;
        n++;
        assert.ok(P.open(s, i)); assert.ok(s.tiles.filter((t, k) => t.face === f && P.open(s, k)).length >= 3);
        assert.ok(s.tiles.some((t, k) => !s.gone[k] && t.face === f && P.why(s, k) === 'top' && P.blockers(s.tiles, s.gone, k).includes(i)));
      }
      s = P.pair(s, a, b);
    }
  }
  assert.ok(n > 0, 'случай ни разу не встретился');
  const s = P.run(P.start(P.dealLevel(3, 'base')), pr([[4, 33], [3, 11], [12, 19]]));
  assert.equal(P.coverTwin(s, 6), 35); assert.equal(P.coverTwin(s, 0), null);
});
