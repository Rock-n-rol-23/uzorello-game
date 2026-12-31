/* ТЗ 3.2, RK-16 (только 4В): попытка первой обычной победы в рекорде и знак «С первой попытки» */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE as P} from './pure.mjs';

const W = (n, x = {}) => ({mode: 'main', n, p: 500, stars: 3, rv: 4, r: 0, s: 0, f: 0, h: 0, sec: 60, norm: 100, pairs: 12, most: 2, date: '2026-12-25', panno: 0, k4: 1, ...x});
/* пройти номера from…to: starts — сколько раз начинали номер до победы, x — поля победы */
const play = (pr, from, to, starts = 1, x = {}) => {
  let marks = [];
  for (let n = from; n <= to; n++) { for (let i = 0; i < starts; i++) pr = P.noteTry(pr, n); const r = P.recordWin(pr, W(n, x)); pr = r.pr; marks = marks.concat(r.marks); }
  return {pr, marks};
};

test('RK-16: попытка первой обычной победы — число стартов номера; повторная победа её не меняет; без числа стартов поля нет', () => {
  let pr = P.noteTry(P.newProgress(), 1);
  pr = P.recordWin(pr, W(1)).pr; assert.equal(pr.best[1].a, 1);
  pr = P.noteTry(P.noteTry(P.noteTry(pr, 2), 2), 2); pr = P.recordWin(pr, W(2)).pr; assert.equal(pr.best[2].a, 3);
  pr = P.noteTry(pr, 1); pr = P.recordWin(pr, W(1, {mode: 'again', p: 900})).pr; assert.equal(pr.best[1].a, 1, 'повтор не трогает попытку');
  const old = P.recordWin(P.newProgress(), W(1)).pr; assert.ok(!('a' in old.best[1]), 'число стартов неизвестно — попытки нет');
  /* запись прежней сборки и номер, засчитанный без партии: попытка не появляется задним числом */
  let was = P.readProgress({v: 3, hard: {}, best: {5: {p: 300, s: 2, t: 80, d: '2026-12-01', h: 0}}, marks: {}});
  was = P.noteTry(was, 5); was = P.recordWin(was, W(5, {mode: 'again', p: 900})).pr; assert.ok(!('a' in was.best[5]));
  let up = P.passUpTo(P.newProgress(), 4); up = P.noteTry(up, 2); up = P.recordWin(up, W(2, {mode: 'again'})).pr; assert.ok(!('a' in up.best[2]));
});

test('RK-16: лёгкая победа — 0; обычная победа после неё берёт номер своей попытки', () => {
  let pr = P.noteTry(P.noteTry(P.noteTry(P.newProgress(), 7), 7), 7);
  pr = P.recordWin(pr, W(7, {easy: 1, stars: 1, p: 0})).pr; assert.equal(pr.best[7].a, 0);
  pr = P.noteTry(pr, 7); pr = P.recordWin(pr, W(7, {mode: 'again'})).pr; assert.equal(pr.best[7].a, 4);
  pr = P.noteTry(pr, 7); pr = P.recordWin(pr, W(7, {mode: 'again', easy: 1, stars: 1})).pr; assert.equal(pr.best[7].a, 4);
});

test('RK-16: знак «С первой попытки» — десять номеров подряд от №3 с первого старта; выдаётся один раз и только в 4В', () => {
  const a = play(P.newProgress(), 1, 11); assert.ok(!a.marks.includes('try1'), '№3–11 — девять');
  assert.equal(P.firstTryRun(a.pr), 9);
  const b = play(a.pr, 12, 12); assert.deepEqual(b.marks.filter(k => k === 'try1'), ['try1']); assert.equal(b.pr.marks.try1, '2026-12-25'); assert.equal(b.pr.fresh, 1);
  const c = play(b.pr, 13, 25); assert.ok(!c.marks.includes('try1'), 'второй раз не выдаётся');
  /* без 4В: попытки пишутся, знака нет ни сразу, ни в списке */
  const off = play(P.newProgress(), 1, 20, 1, {k4: 0}); assert.ok(!off.marks.includes('try1') && !off.pr.marks.try1); assert.equal(P.firstTryRun(off.pr), 18);
  assert.deepEqual(P.marksOf(off.pr, false), P.MARKS); assert.equal(P.MARKS.length, 14);
  assert.deepEqual(P.marksOf(off.pr, true), P.MARKS_ALL); assert.deepEqual(P.marksOf(b.pr, false), P.MARKS_ALL, 'полученный знак виден и без 4В');
  /* игрок попал в 4В позже: знак приходит со следующей победой, если ряд уже есть */
  const late = play(off.pr, 21, 21); assert.ok(late.marks.includes('try1'));
});

test('RK-16: ряд обрывают второй старт, лёгкая победа и запись без попытки; учебные №1 и №2 не считаются', () => {
  const brk = (n, f) => { let q = play(P.newProgress(), 1, n - 1); q = f(q.pr); return play(q.pr, n + 1, n + 9); };
  const second = brk(8, pr => play(pr, 8, 8, 2)); assert.ok(!second.marks.includes('try1')); assert.equal(P.firstTryRun(second.pr), 9);
  assert.ok(play(second.pr, 18, 18).marks.includes('try1'), 'после обрыва — десять новых подряд');
  const easy = brk(8, pr => { let q = P.noteTry(P.noteTry(P.noteTry(pr, 8), 8), 8); return {pr: P.recordWin(q, W(8, {easy: 1, stars: 1, p: 0})).pr}; });
  assert.ok(!easy.marks.includes('try1')); assert.equal(easy.pr.best[8].a, 0);
  /* обычная победа на №8 после лёгкой ряд не чинит: попытка четвёртая */
  let fix = P.noteTry(easy.pr, 8); fix = P.recordWin(fix, W(8, {mode: 'again'})); assert.equal(fix.pr.best[8].a, 4); assert.ok(!fix.marks.includes('try1'));
  const old = brk(8, pr => ({pr: P.recordWin(pr, W(8)).pr})); assert.ok(!('a' in old.pr.best[8])); assert.ok(!old.marks.includes('try1'));
  /* №1 и №2 со второго старта ряд №3–12 не портят; сами они в ряд не входят */
  let t = play(P.newProgress(), 1, 2, 2); t = play(t.pr, 3, 12); assert.ok(t.marks.includes('try1'));
  const two = play(P.newProgress(), 1, 10); assert.equal(P.firstTryRun(two.pr), 8);
  /* существующему игроку задним числом ничего: у его рекордов попытки нет */
  const vet = P.readProgress({v: 3, hard: {}, best: Object.fromEntries(Array.from({length: 30}, (_, i) => [i + 1, {p: 500, s: 3, t: 60, d: '2026-12-01', h: 1}])), marks: {}, next: 31});
  assert.equal(P.firstTryRun(vet), 0); const v = play(vet, 31, 39); assert.ok(!v.marks.includes('try1')); assert.ok(play(v.pr, 40, 40).marks.includes('try1'));
});

test('RK-16: попытка и знак переживают чтение, перенос и объединение; мусор отбрасывается', () => {
  const a = play(P.newProgress(), 1, 12).pr, back = P.readProgress(JSON.parse(JSON.stringify(a)));
  assert.deepEqual(back.best, a.best); assert.equal(back.marks.try1, a.marks.try1);
  const bad = P.readProgress({...JSON.parse(JSON.stringify(a)), best: {1: {p: 1, s: 1, t: 1, d: '', h: 0, a: -1}, 2: {p: 1, s: 1, t: 1, d: '', h: 0, a: 1.5}, 3: {p: 1, s: 1, t: 1, d: '', h: 0, a: '2'}, 4: {p: 1, s: 1, t: 1, d: '', h: 0, a: 0}}});
  assert.ok(!('a' in bad.best[1]) && !('a' in bad.best[2]) && !('a' in bad.best[3])); assert.equal(bad.best[4].a, 0);
  /* объединение: известная попытка важнее неизвестной, победа важнее лёгкой, из двух — меньшая; повтор ничего не меняет */
  const x = {...P.newProgress(), best: {1: {p: 5, s: 1, t: 9, d: '', h: 0, a: 3}, 2: {p: 5, s: 1, t: 9, d: '', h: 0}, 3: {p: 5, s: 1, t: 9, d: '', h: 0, a: 0}, 4: {p: 5, s: 1, t: 9, d: '', h: 0}}, marks: {}};
  const y = {...P.newProgress(), best: {1: {p: 5, s: 1, t: 9, d: '', h: 0, a: 2}, 2: {p: 5, s: 1, t: 9, d: '', h: 0, a: 1}, 3: {p: 5, s: 1, t: 9, d: '', h: 0, a: 5}, 4: {p: 5, s: 1, t: 9, d: '', h: 0}}, marks: {try1: '2026-12-20'}};
  const m = P.mergeProgress(x, y); assert.deepEqual([1, 2, 3, 4].map(n => m.best[n].a), [2, 1, 5, undefined]); assert.equal(m.marks.try1, '2026-12-20');
  assert.deepEqual(P.mergeProgress(m, y), m); assert.deepEqual(P.mergeProgress(y, x).best, m.best);
  for (const l of ['ru', 'en']) { assert.ok(P.say(l, 'mark', {k: 'try1'}).length > 3); assert.ok(P.say(l, 'markHow', {k: 'try1'}).length > 10); assert.ok(!/израз/i.test(P.say(l, 'mark', {k: 'try1'}) + P.say(l, 'markHow', {k: 'try1'}))); }
});
