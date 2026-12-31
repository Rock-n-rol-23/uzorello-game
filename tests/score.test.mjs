import test from 'node:test';
import assert from 'node:assert/strict';
import {PURE as P} from './pure.mjs';
import {mk} from './helpers.mjs';

/* ряд без перекрытий: все плитки свободны через одну; рисунки 0, 2 — сад, 4 — двор, 1 — печь */
const flat = faces => P.start(mk(faces, faces.map((_, i) => ({x: i * 4, y: 0, z: 0}))));
/* пример и пороги звёзд — по правилам версии 3 (доля очков); правила версии 4 проверяет stage2.test.mjs */
const ex = {n: 19, pairs: 54, ser: 16, h: 0, s: 2, f: 1, ms: 290e3, cls: 1, rv: 3};

test('T-05: пример из ТЗ — 876 очков, две звезды, до третьей 96', () => {
  const r = P.score(ex);
  assert.deepEqual([r.base, r.series, r.hint, r.shelf, r.mix, r.pace, r.total, r.stars, r.toNext, r.norm], [540, 160, 108, 0, 0, 68, 876, 2, 96, 324]);
});
test('темп: не больше 20% базы, медленная игра не штрафуется', () => {
  assert.equal(P.score({...ex, ms: 1000}).pace, 108);
  assert.equal(P.score({...ex, ms: 9e6}).pace, 0);
  assert.equal(P.score({...ex, ms: 9e6}).total, 808);
});
test('класс: трудный ×1,5, испытание ×2; звёзды считаются без множителя, недостающее — с ним', () => {
  const h = P.score({...ex, cls: 2}), x = P.score({...ex, cls: 3});
  assert.deepEqual([h.total, x.total, h.stars, x.stars, h.toNext, x.toNext], [1314, 1752, 2, 2, 144, 192]);
});
test('звёзды: №1–2 дают три, победа — не меньше одной, пороги своей главы', () => {
  const bad = {pairs: 50, ser: 0, h: 3, s: 5, f: 2, ms: 9e6, cls: 1, rv: 3};
  assert.deepEqual([1, 2, 3, 11, 60, 300].map(n => P.score({...bad, n}).stars), [3, 3, 1, 1, 1, 1]);
  /* 1,40 базы: вторая звезда в главах 1 и 2, в главах 3 и 4 ещё нет */
  assert.deepEqual([9, 25, 26, 41, 99].map(n => P.score({...bad, n, ser: 20}).stars), [2, 2, 1, 1, 1]);
});

test('серия: пара той же семьи подряд; другая семья, полка и подсказка её рвут', () => {
  let s = flat([0, 0, 2, 2, 4, 4, 8, 8, 10, 10, 21, 21]);
  s = P.pair(s, 0, 1); assert.deepEqual([s.run, s.ser], [1, 0]);
  s = P.pair(s, 2, 3); assert.deepEqual([s.run, s.ser], [2, 1]);
  s = P.pair(s, 4, 5); assert.deepEqual([s.run, s.ser, s.most], [1, 1, 2]);
  s = P.pair(s, 6, 7); s = P.pair(s, 8, 9); assert.deepEqual([s.run, s.ser], [2, 2]);
  const hint = P.pair(P.snap(s), 10, 11); assert.deepEqual([hint.run, hint.ser], [1, 2]);
  const shelf = P.pair(P.shelve(s, 10), 10, 11); assert.deepEqual([shelf.run, shelf.ser], [1, 2]);
});
test('T-06: отмена и повтор хода счёт не меняют', () => {
  let s = P.pair(flat([0, 0, 2, 2, 4, 4]), 0, 1); const one = P.pair(s, 2, 3), two = P.pair(P.undo(one), 2, 3);
  assert.deepEqual([one.ser, one.run, one.most], [two.ser, two.run, two.most]);
  assert.equal(P.undo(one).ser, 0);
  /* подсказка прервала серию: отмена её не возвращает, и следующая пара начинает новую */
  const hinted = P.undo(P.snap(two)); assert.equal(hinted.fam, null); assert.equal(P.pair(hinted, 2, 3).run, 1); assert.equal(P.pair(hinted, 2, 3).ser, 0);
});
test('перемешивание серию не рвёт', () => {
  let s = P.pair(flat([0, 0, 2, 2, 4, 4]), 0, 1); s = P.reshuffle(s, 5).state;
  assert.equal(s.fam, 0); assert.equal(s.run, 1);
});
test('серия и подсказка переживают сохранение: в начале, в середине и на последнем ходу', () => {
  const q = P.dealParts(11, 'base')[0], c = {mode: 'main', id: 'a', deck: q.deck, sil: q.sil, lvl: 11, ms: 5};
  let s = P.snap(P.startPart(q));
  for (let i = 0; i < 9; i++) { const p = P.pairs(s)[0]; if (!p) break; s = P.pair(s, ...p); if (i === 4) s = P.snap(s); }
  const back = r => P.restoreGame(JSON.parse(JSON.stringify(r))), a = back(P.packGame(c, s)), b = back(P.packGame(c, P.snap(s)));
  assert.deepEqual([a.state.fam, a.state.run, a.state.ser, a.state.most, a.state.cut], [s.fam, s.run, s.ser, s.most, 0]);
  assert.deepEqual([b.state.fam, b.state.run, b.state.ser, b.state.cut], [null, 0, s.ser, 1]);
  assert.equal(JSON.stringify(P.packGame(c, a.state)), JSON.stringify(P.packGame(c, s)));
  assert.equal(!!a.c.ns, false);
});
test('партия до версии 3.0 доигрывается без серий, а только что розданная — с ними', () => {
  const q = P.dealParts(18, 'base', {ver: 2}), c = {mode: 'main', id: 'a', deck: q[0].deck, sil: q[0].sil, lvl: 18, ms: 5, multi: {i: 0, list: q, res: []}};
  const s0 = P.startPart(q[0]), s1 = P.pair(s0, ...P.pairs(s0)[0]), old = s => { const {sc, ...o} = JSON.parse(JSON.stringify(P.packGame(c, s))); return o; };
  assert.equal(old(s1).map, 2);
  const a = P.restoreGame(old(s1)), b = P.restoreGame(old(s0));
  assert.equal(a.c.ns, true); assert.equal(a.c.multi.list.length, 2); assert.equal(P.partResult({...a.state, ser: 4}, a.c).e, 0);
  assert.equal(b.c.ns, undefined);
  assert.equal('sc' in P.packGame(a.c, a.state), false);
});

test('семьи: у каждого из 43 узоров одна, размеры по таблице 7.1, в раскладах 5, 6, 6, 6, 6 и 7', () => {
  const n = l => [0, 1, 2, 3, 4, 5].map(f => l.filter(i => P.FAMILY[i] === f).length);
  assert.equal(P.FAMILY.length, P.FACES);
  assert.deepEqual(n(P.FAMILY.slice(0, P.BASE_FACES).map((_, i) => i)), [7, 7, 7, 7, 7, 8]);
  assert.deepEqual(n(P.POOL), [5, 6, 6, 6, 6, 7]);
});

const win = (n, o = {}) => ({mode: 'main', n, p: 700, s: 0, f: 1, h: 0, stars: 2, sec: 300, norm: 300, pairs: 50, most: 1, date: '2026-12-23', panno: 0, ...o});
test('прогресс: запись версии 1 читается с печатями, пройденные расклады получают одну звезду без рекорда', () => {
  const p = P.passUpTo(P.readProgress({v: 1, hard: {10: '2026-12-23', 15: '2026-12-24'}}), 18);
  assert.deepEqual(p.hard, {10: '2026-12-23', 15: '2026-12-24'});
  assert.equal(Object.keys(p.best).length, 17); assert.deepEqual(p.best[17], {p: 0, s: 1, t: 0, d: '', h: 0});
  assert.equal(P.points(p), 0); assert.equal(P.starsOf(p), 17); assert.equal(P.starsOf(p, 0), 10);
});
test('прогресс: чужие и испорченные поля', () => {
  for (const bad of [null, 5, [], {v: 4, hard: {}}, {v: 2}, {v: 1, hard: 7}]) assert.equal(P.readProgress(bad), null);
  const p = P.readProgress({v: 2, hard: {x: 1, 10: 'нет', 15: '2026-01-02'}, best: {7: {p: -5, s: 9, t: 'a', d: 1}, z: {}, 8: null}, pts: 'x', marks: {first: '2026-01-02', чужой: '2026-01-02'}, day: {d: 'x'}, ws: {step: 3}});
  assert.deepEqual(p, {v: 3, hard: {15: '2026-01-02'}, best: {7: {p: 0, s: 3, t: 0, d: '', h: 0}}, pts: 0, day: null, days: 0, marks: {first: '2026-01-02'}, fresh: 0, last: {}, next: 1, tries: {}, theme: 'auto', table: 'auto', decor: {curtains: 0}, seen: {ws: [], ch: []}, ws: {step: 3}});
});
test('T-08, B-07, B-10: повтор хуже рекорда ничего не отнимает, лучше — обновляет; очки мастера растут на разницу', () => {
  let r = P.recordWin(P.newProgress(), win(12)); assert.deepEqual([r.up, r.quick, r.star, r.had], [true, true, true, false]);
  r = P.recordWin(r.pr, win(12, {p: 500, stars: 1, sec: 400, h: 2, date: '2026-12-25'})); assert.deepEqual([r.up, r.quick, r.star], [false, false, false]);
  assert.deepEqual(r.pr.best[12], {p: 700, s: 2, t: 300, d: '2026-12-23', h: 1}); assert.equal(P.points(r.pr), 700);
  r = P.recordWin(r.pr, win(12, {p: 900, stars: 3, sec: 350, date: '2026-12-26'}));
  assert.deepEqual(r.pr.best[12], {p: 900, s: 3, t: 300, d: '2026-12-26', h: 1}); assert.equal(P.points(r.pr), 900);
});
test('расклад дня: очки складываются по дням, повтор в тот же день даёт только прибавку', () => {
  let p = P.recordWin(P.newProgress(), win(0, {mode: 'day', p: 200})).pr; p = P.recordWin(p, win(0, {mode: 'day', p: 150})).pr; assert.equal(P.points(p), 200);
  p = P.recordWin(p, win(0, {mode: 'day', p: 260})).pr; assert.equal(P.points(p), 260);
  p = P.recordWin(p, win(0, {mode: 'day', p: 100, date: '2026-12-24'})).pr; assert.equal(P.points(p), 360); assert.deepEqual(p.best, {});
});
test('звания и знаки: выдаются один раз, учебные расклады мастерства не дают', () => {
  let r = P.recordWin(P.newProgress(), win(1, {stars: 3, f: 0, sec: 5, norm: 36, pairs: 6})); assert.deepEqual(r.marks, ['first']);
  r = P.recordWin(r.pr, win(3, {stars: 3, f: 0, most: 5, sec: 240, p: 1500})); assert.deepEqual(r.marks, ['clean', 'five', 'three', 'fast']); assert.equal(r.rank, 1);
  r = P.recordWin(r.pr, win(3, {stars: 3, f: 0, most: 5, sec: 240, p: 1500})); assert.deepEqual([r.marks, r.rank], [[], null]);
  let p = P.newProgress(); for (let n = 1; n <= 10; n++) p = P.recordWin(p, win(n, {stars: 3, f: 1})).pr;
  assert.deepEqual(Object.keys(p.marks).sort(), ['chapOwn', 'chapStars', 'first', 'own', 'three']);
  assert.deepEqual(P.recordWin(p, win(60, {panno: 7})).marks, ['panno', 'way']);
  /* «Неделя у печи»: семь разных дней; второй выигрыш того же дня не считается */
  const day = d => win(0, {mode: 'day', date: '2026-12-' + d}); let w = P.newProgress(), last = [];
  for (const d of [10, 10, 11, 12, 13, 14, 15]) { const q = P.recordWin(w, day(d)); w = q.pr; last = q.marks; }
  assert.equal(w.days, 6); assert.ok(!last.includes('week')); assert.ok(P.recordWin(w, day(16)).marks.includes('week'));
  assert.deepEqual([0, 1499, 1500, 13999, 46000, 1e9].map(P.rankOf), [0, 0, 1, 2, 5, 5]);
});
test('главы: границы и свободные расклады', () => { assert.deepEqual([1, 10, 11, 25, 26, 40, 41, 60, 61, 500].map(P.chapterOf), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4]); });
