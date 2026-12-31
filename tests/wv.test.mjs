/* W и V (tools/wv-lib.mjs): боты приложения А, счёт V, интервал Уилсона, воспроизводимость */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE as P} from './pure.mjs';
import {mk} from './helpers.mjs';
import {playW, runW, playV, runV, levelW, levelV, wilson, place, crew, seedOf, BOTS} from '../tools/wv-lib.mjs';

const part = (n, form) => { const q = P.dealParts(n, form, {ver: 3})[0]; return {deck: q.deck, tiles: P.startPart(q).tiles}; };

/* те же боты, но прямо на состояниях PURE, строка в строку с приложением А */
function slow(tiles, slots, bot, seed) {
  const r = P.rng(seed), rnd = l => l[Math.floor(r() * l.length)], moves = [];
  const freeOf = s => s.tiles.map((t, i) => i).filter(i => P.free(s.tiles, s.gone, i));
  const top = (l, f) => { const v = l.map(f), m = Math.max(...v); return rnd(l.filter((_, i) => v[i] === m)); };
  let s = P.start({form: '', tiles}, slots);
  for (;;) {
    if (P.cleared(s)) return {win: true, most: s.most, moves};
    const p = P.pairs(s);
    if (p.length) {
      const same = p.filter(q => P.FAMILY[s.tiles[q[0]].face] === s.fam);
      const [a, b] = bot === 'thoughtful' ? top(p, q => freeOf(P.pair(s, ...q)).length) : rnd(bot === 'series' && same.length ? same : p);
      s = P.pair(s, a, b); moves.push({t: 'pair', a, b}); continue;
    }
    const F = freeOf(s);
    if (s.shelf.length >= slots || !F.length) return {win: false, most: s.most, moves};
    const a = bot === 'thoughtful' ? top(F, t => { const n = P.shelve(s, t); return 1000 * (P.pairs(n).length > 0) + freeOf(n).length; }) : rnd(F);
    s = P.shelve(s, a); moves.push({t: 'shelf', a});
  }
}

test('W: быстрая партия совпадает с партией на состояниях PURE ход за ходом', () => {
  let shelves = 0, wins = 0, all = 0;
  for (const [n, form] of [[6, 'tall'], [8, 'base'], [40, 'tall']]) for (const bot of BOTS) for (const slots of [1, 2, 3]) for (let g = 0; g < 3; g++) {
    const {tiles} = part(n, form), a = playW(tiles, slots, bot, 100 + g, true);
    assert.deepEqual(a, slow(tiles, slots, bot, 100 + g), `№${n} ${form} ${bot}, мест ${slots}, зерно ${100 + g}`);
    shelves += a.moves.filter(m => m.t === 'shelf').length; wins += a.win; all++;
  }
  assert.ok(shelves > 0 && wins > 0 && wins < all, 'в выборке есть переносы, победы и поражения');
});
test('W и V: одно зерно — один итог, другая метка — другие партии', () => {
  const q = {...part(8, 'tall'), slots: 2, games: 60};
  assert.deepEqual(runW({...q, bot: 'novice', label: 'а'}), runW({...q, bot: 'novice', label: 'а'}));
  assert.notEqual(seedOf('а', q.deck, 2, 'novice', 1), seedOf('б', q.deck, 2, 'novice', 1));
  assert.deepEqual(runV({...q, games: 3}), runV({...q, games: 3}));
});
test('W и V: число потоков и нарезка на куски не меняют итог', async () => {
  const q = {...part(6, 'tall'), slots: 2}, jobs = [{kind: 'W', ...q, bot: 'novice', games: 600}, {kind: 'V', ...q, games: 12}], c = crew(3);
  try { const [w, v] = await c.run(jobs); assert.deepEqual(w, runW(jobs[0])); assert.deepEqual(v, runV(jobs[1])); } finally { await c.stop(); }
});
test('W вдумчивого на маленькой раздаче равна 1, на заведомо запертой — 0', () => {
  const {tiles, deck} = part(3, 'base');
  assert.equal(runW({tiles, deck, slots: 2, bot: 'thoughtful', games: 200}).wins, 200);
  /* столбик А Б А Б: без двух мест не разобрать */
  const column = mk([0, 1, 0, 1], [3, 2, 1, 0].map(z => ({x: 0, y: 0, z}))).tiles;
  assert.equal(runW({tiles: column, deck: 'к', slots: 1, bot: 'thoughtful', games: 20}).wins, 0);
  assert.equal(runW({tiles: column, deck: 'к', slots: 2, bot: 'thoughtful', games: 20}).wins, 20);
});
test('приложение Ж.1: №10 на зёрнах ТЗ даёт 55,17% и 49,80% побед', () => {
  const q = {...part(10, 'tall'), slots: 2, from: 0, games: 10000, seeds: 20261224 + 50000 * 10};
  assert.equal(runW({...q, bot: 'novice'}).wins, 5517);
  assert.equal(runW({...q, bot: 'series'}).wins, 4980);
});
test('бот «серии» продолжает семью всегда, когда такая пара есть; перенос серию обрывает', () => {
  const {tiles} = part(9, 'tall'), fam = p => P.FAMILY[tiles[p[0]].face]; let kept = 0, missed = 0;
  const walk = (bot, seed) => { let s = P.start({form: '', tiles}, 2);
    for (const m of playW(tiles, 2, bot, seed, true).moves) {
      if (m.t === 'pair' && s.fam != null && P.pairs(s).some(p => fam(p) === s.fam)) { if (fam([m.a]) === s.fam) { if (bot === 'series') kept++; } else if (bot === 'series') assert.fail('семья не продолжена'); else missed++; }
      s = m.t === 'pair' ? P.pair(s, m.a, m.b) : P.shelve(s, m.a);
      if (m.t === 'shelf') assert.equal(s.fam, null);
    } };
  for (let g = 0; g < 15; g++) { walk('series', g); walk('novice', g); }
  assert.ok(kept > 20, `продолжений ${kept}`); assert.ok(missed > 0, 'случайный бот семью не ищет');
});
test('интервал Уилсона на известных значениях', () => {
  const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 5e-4, `${a} и ${b}`));
  near(wilson(5, 10), [.2366, .7634]); near(wilson(0, 10), [0, .2775]); near(wilson(10, 10), [.7225, 1]); near(wilson(81, 263), [.2553, .3662]);
  assert.deepEqual(wilson(0, 0), [0, 1]);
});
test('пограничный — интервал пересекает границу; граница 100% не пересекается', () => {
  assert.equal(place([.66, .8], [.65, .9]), 'in'); assert.equal(place([.6, .7], [.65, .9]), 'edge'); assert.equal(place([.85, .95], [.65, .9]), 'edge');
  assert.equal(place([.91, .95], [.65, .9]), 'out'); assert.equal(place([.97, 1], [.9, 1]), 'in'); assert.equal(place([.88, .95], [.9, 1]), 'edge');
});
test('V: ответ unknown не считается ни гибельным ходом, ни проигрышем', () => {
  const {tiles} = part(3, 'base'), unknown = () => ({status: 'unknown'}), dead = () => ({status: 'dead'});
  let clean = 0;
  for (let g = 0; g < 40; g++) {
    const q = playV(tiles, 2, g, {solve: unknown});
    assert.equal(q.seen, 0); assert.equal(q.unknown, q.asked);
    if (!q.stuck) { clean++; assert.equal(q.dead, 0); }
  }
  const x = levelV([Array.from({length: 40}, (_, g) => playV(tiles, 2, g, {solve: unknown}))], 0);
  assert.equal(x.ok, clean); assert.equal(x.unknown, 1); assert.equal(x.unknownGames, 1); assert.equal(x.high, 1);
  /* все ходы гибельные: ходить некуда, это проигрыш */
  const d = playV(tiles, 2, 1, {solve: dead}); assert.equal(d.dead, Infinity); assert.equal(d.unknown, 0);
});
test('V считает гибельные ходы так же, как мерка D (tools/measure.mjs)', async () => {
  const {play} = await import('../tools/measure.mjs'), {tiles} = part(10, 'tall');
  for (let g = 1; g <= 8; g++) assert.equal(playV(tiles, 2, g).seen, play(tiles, 'tall', g));
});
test('несколько полей: W — произведение, гибельные ходы V складываются в одной попытке', () => {
  const w = levelW([{games: 100, wins: 80, long: 40}, {games: 100, wins: 50, long: 0}]);
  assert.ok(Math.abs(w.W - .4) < 1e-12); assert.ok(w.ci[0] < .4 && w.ci[1] > .4); assert.ok(Math.abs(w.long - .5) < 1e-12);
  const t = (dead, unknown = 0) => ({dead, seen: dead === Infinity ? 0 : dead, unknown, asked: 10, stuck: dead === Infinity}), v = levelV([[t(1), t(2), t(0)], [t(1), t(1), t(Infinity, 1)]], 2);
  assert.equal(v.ok, 1); assert.equal(v.high, 2 / 3); assert.equal(v.doubt, 1); assert.equal(v.forced, 0);
  /* остановка без unknown — не сомнение решателя: верхняя граница не растёт */
  const z = levelV([[t(1), t(Infinity)]], 2); assert.equal(z.high, .5); assert.equal(z.doubt, 0); assert.equal(z.forced, 1);
});
