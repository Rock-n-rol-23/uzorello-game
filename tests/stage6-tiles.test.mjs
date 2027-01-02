/* Этап 6 ТЗ 3.2, рисунки плиток: узоры глав (TL-04), пулы глав 2–4 (TL-05), геометрия под народный орнамент (TL-06), кромка главы (TL-07),
   лицо и семья при замене рисунка (TL-08), художественные замены в панно (PN-04). Раздачи без пула обязаны совпадать со сборкой 21ab958 — это держит tests/stage4 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PURE as P} from './pure.mjs';
import {make, edges} from '../art/motifs-4.mjs';

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8'), page = read('../index.html'), js = o => JSON.parse(JSON.stringify(o));
const block = (s, name) => { const m = s.match(new RegExp('/\\*<' + name + '>\\*/([\\s\\S]*?)/\\*</' + name + '>\\*/')); assert.ok(m, 'нет блока ' + name); return m[1]; };
/* рисунки здесь не нужны: помощники разметки заменены пустыми */
const blank = () => '', ART = make({rot: blank, ln: blank, cl: blank, at: blank, mir: blank, dot: blank, r1: x => x}), CH = ['gzhel', 'khokhloma', 'gorodets'];
const fams = l => [0, 1, 2, 3, 4, 5].map(f => l.filter(i => P.FAMILY[i] === f).length);
const LEVELS = Array.from({length: 50}, (_, i) => 11 + i);

test('встроенные рисунки версии 3 равны art/motifs-4.mjs', () => { assert.equal(block(page, 'art4'), block(read('../art/motifs-4.mjs'), 'art4')); });

test('TL-04, TL-08: 24 узора глав — новые лица 43–66, за ними золотой ключ 67; прежние номера и семьи не сдвинуты, семья лица равна семье рисунка', () => {
  assert.equal(P.BASE_FACES, 43); assert.equal(P.FACES, 68); assert.equal(P.FAMILY.length, 68); assert.equal(P.KEY, 67);
  assert.deepEqual(P.FAMILY.slice(0, 43), [0, 3, 0, 2, 2, 5, 5, 5, 0, 1, 0, 4, 5, 5, 2, 5, 4, 1, 3, 5, 4, 0, 2, 0, 1, 3, 2, 1, 1, 1, 1, 3, 4, 4, 3, 0, 4, 5, 2, 4, 2, 3, 3]);
  CH.forEach((k, c) => { assert.equal(ART[k].length, 8); ART[k].forEach((m, j) => { const face = 43 + c * 8 + j; assert.equal(P.FAMILY[face], m.fam, m.n); assert.equal(m.g, [4, 2, 1, 3, 6, 5][m.fam], m.n + ': главная краска — краска семьи'); }); });
  assert.deepEqual(Object.keys(ART.redo).map(Number), [7, 12, 13, 15]);
  for (const i of [7, 12, 13, 15]) assert.equal(P.FAMILY[i], 5, 'геометрия остаётся в семье «Небо и узоры»');
});

test('TL-03: у всех 68 рисунков есть названия на двух языках, у новых они совпадают с названием рисунка', () => {
  assert.equal(P.WORDS.ru.length, 68); assert.equal(P.WORDS.en.length, 68);
  for (let i = 0; i < 68; i++) {
    const r = P.WORDS.ru[i], e = P.WORDS.en[i];
    assert.ok(Array.isArray(r) && r.length === 5 && r.slice(0, 4).every(w => typeof w === 'string' && w) && 'fmnp'.includes(r[4]), 'ru ' + i);
    assert.ok(Array.isArray(e) && e.length === 2 && e.every(w => typeof w === 'string' && w), 'en ' + i);
  }
  CH.forEach((k, c) => ART[k].forEach((m, j) => assert.equal(P.WORDS.ru[43 + c * 8 + j][0], m.n.toLowerCase(), m.n)));
  /* названия в одной колоде главы не повторяются: читалка различает все 36 */
  for (const i of [1, 2, 3]) { P.setArt(P.ART_V); const names = P.chapterPool(i).map(f => P.WORDS.ru[f][0]); assert.equal(new Set(names).size, 36, 'глава ' + (i + 1)); }
  assert.ok(!/израз/i.test(JSON.stringify([P.WORDS.ru.slice(43), ART])), 'запретное слово в названиях');
});

test('TL-05: пул главы — 8 узоров главы и 28 общих, по семьям 5, 6, 6, 6, 6 и 7, как в общем пуле', () => {
  assert.deepEqual(fams(P.POOL), [5, 6, 6, 6, 6, 7]);
  for (const i of [1, 2, 3]) {
    const pool = P.chapterPool(i), own = pool.filter(f => f >= 43), sub = P.CH_SUB[i];
    assert.equal(pool.length, 36); assert.equal(new Set(pool).size, 36);
    assert.deepEqual(own.slice().sort((a, b) => a - b), Array.from({length: 8}, (_, j) => 43 + (i - 1) * 8 + j), 'все восемь узоров главы ' + (i + 1));
    assert.equal(pool.filter(f => f < 43).length, 28); assert.deepEqual(fams(pool), [5, 6, 6, 6, 6, 7]);
    for (const [from, to] of Object.entries(sub)) { assert.ok(P.POOL.includes(+from), 'заменяется узор общего пула'); assert.equal(P.FAMILY[from], P.FAMILY[to], `№${from} → №${to}: семья та же`); }
    assert.ok(new Set(own.map(f => P.FAMILY[f])).size >= 5, 'узоры главы распределены по семьям');
  }
  assert.equal(P.CH_SUB[0], null); assert.deepEqual(P.chapterPool(0), P.POOL); assert.deepEqual(P.chapterPool(7), P.POOL);
  assert.deepEqual([1, 10, 11, 25, 26, 40, 41, 60, 61, 100].map(P.poolAt), [0, 0, 1, 1, 2, 2, 3, 3, 0, 0]);
});

test('TL-05, TL-08: раздача главы — прежняя раздача с заменой лиц: те же пары, семьи, решение и трудность; имя с меткой главы', () => {
  let own = 0, deals = 0;
  for (const n of LEVELS) for (const v of P.mapLevel(n).variants) {
    const i = P.poolAt(n), was = P.dealParts(n, v.form), now = P.dealParts(n, v.form, {pool: i}), sub = P.CH_SUB[i];
    assert.equal(now.length, was.length);
    /* запись такой партии читается обратно с теми же лицами */
    { const c = {mode: 'main', id: 't' + n, deck: now[0].deck, sil: now[0].sil, lvl: n, ms: 0, ...(now.length > 1 ? {multi: {i: 0, list: now.map(q => ({...q})), res: []}} : {})}, r = P.restoreGame(js(P.packGame(c, P.startPart(now[0]))));
      assert.ok(r, '№' + n + ': запись читается'); assert.deepEqual(r.state.tiles.map(t => t.face), now[0].faces); assert.equal(r.c.deck, now[0].deck); }
    now.forEach((q, k) => {
      const o = was[k], d = P.dealMap(v.list[k], v.form, o.deck.split(':').length > 5 ? String(n) : '');
      assert.equal(q.deck, o.deck + ':c' + (i + 1)); assert.equal(q.sil, o.sil); assert.equal(q.form, o.form);
      assert.deepEqual(q.faces, o.faces.map(f => (f in sub ? sub[f] : f)), '№' + n);
      assert.deepEqual(q.faces.map(f => P.FAMILY[f]), o.faces.map(f => P.FAMILY[f]), '№' + n + ': семьи плиток те же');
      /* пары те же: два места одного лица остались местами одного лица */
      const key = f => f.map((x, a) => f.indexOf(x) + ':' + a).join(); assert.equal(key(q.faces.map(String)), key(o.faces.map(String)));
      assert.equal(P.verOf(q.deck), 3);
      assert.equal(P.isHard({mode: 'main', lvl: n, deck: q.deck}), P.isHard({mode: 'main', lvl: n, deck: o.deck}), '№' + n + ': печать');
      assert.deepEqual(d.faces, o.faces); assert.ok(P.cleared(P.run(P.startPart(q), d.solution.map(([a, b]) => ({t: 'pair', a, b})))), `№${n} ${v.form}: решение прежней раздачи проходит`);
      own += new Set(q.faces.filter(f => f >= 43)).size; deals++;
    });
  }
  assert.ok(own / deals > 2.5, 'узоров главы в поле в среднем ' + (own / deals).toFixed(2));
  /* вне глав 2–4 пула нет: глава 1 и расклады после №60 раздаются по-прежнему */
  for (const n of [3, 6, 10, 61, 72, 101]) for (const v of P.mapLevel(n).variants) assert.deepEqual(P.dealParts(n, v.form, {pool: P.poolAt(n)}), P.dealParts(n, v.form), '№' + n);
  /* каждый узор главы встречается в раскладах своей главы */
  for (const i of [1, 2, 3]) { const seen = new Set(); for (const n of LEVELS.filter(x => P.poolAt(x) === i)) for (const v of P.mapLevel(n).variants) for (const q of P.dealParts(n, v.form, {pool: i})) q.faces.forEach(f => f >= 43 && seen.add(f)); assert.equal(seen.size, 8, 'глава ' + (i + 1)); }
});

test('MP-07: партия живой сборки 82728b3 продолжается со своими лицами, ходами и рисунками версии 2', () => {
  const fix = JSON.parse(read('./fixtures/main-82728b3.json'));
  for (const [n, rec] of Object.entries(fix.games)) {
    const r = P.restoreGame(js(rec)); assert.ok(r, '№' + n + ': запись читается');
    assert.equal(r.c.deck, rec.deck); assert.ok(!/:c\d$/.test(r.c.deck)); assert.equal(r.c.av, 2); assert.equal(P.artOf(r.c), 2);
    assert.deepEqual(r.state.tiles.map(t => t.face), rec.faces); assert.ok(rec.faces.every(f => f < 43)); assert.equal(P.moves(r.state).length, 3);
    assert.ok(P.solve(r.state, 200000).moves.length > 0, '№' + n + ': партия проходима');
    if (rec.multi) assert.deepEqual(r.c.multi.list.map(q => q.faces), rec.multi.list.map(q => q.faces));
    /* запись не меняется от чтения и повторной упаковки */
    const again = js(P.packGame(r.c, r.state)); assert.deepEqual(again.faces, rec.faces); assert.equal(again.av, 2); assert.equal(again.deck, rec.deck);
  }
});

test('версии рисунков: 1–4 читаются как свои, 5 — нынешняя (золотой ключ и особые плитки); новая партия получает версию 5', () => {
  assert.equal(P.ART_V, 5); assert.deepEqual([{}, {av: 1}, {av: 2}, {av: 3}, {av: 4}, {av: 5}, {av: 6}, null].map(P.artOf), [1, 1, 2, 3, 4, 5, 1, 1]);
  assert.equal(P.setArt(1), 1); assert.equal(P.setArt(2), 2); assert.equal(P.setArt(3), 3); assert.equal(P.setArt(4), 4); assert.equal(P.setArt(P.ART_V), 5);
  /* названия перерисованной геометрии прежние: слова от версии не зависят */
  for (const v of [1, 2, 3]) { P.setArt(v); assert.deepEqual([7, 12, 13, 15].map(i => P.WORDS.ru[i][0]), ['ромб', 'завиток', 'шашки', 'волны']); }
  P.setArt(P.ART_V);
  assert.match(page, /const motif = m => \(artOld && MOTIFS_OLD\[m\]\) \|\| \(artV < 3 && MOTIFS_V2\[m\]\) \|\| MOTIFS\[m\];/);
});

test('PN-04: панно глав 2–4 выложено узорами главы; привязка к клеткам и счёт прежние', () => {
  assert.equal(P.CHAPTERS[0].style, 'base'); assert.deepEqual(P.CHAPTERS[0].motifs, [1, 18, 31, 34, 14, 16, 0, 5]);
  [1, 2, 3].forEach(i => { assert.equal(P.CHAPTERS[i].style, 'art'); assert.deepEqual(P.CHAPTERS[i].motifs, Array.from({length: 8}, (_, j) => 43 + (i - 1) * 8 + j)); });
  const pr = P.newProgress(), best = {}; for (let n = 1; n <= 18; n++) best[n] = {p: 100, s: 1, t: 10, d: '2026-12-20', h: 0};
  const pn = P.chapterPanno({...pr, best}, 1); assert.equal(pn.got, 8); assert.equal(pn.of, 15); assert.equal(pn.style, 'art');
  for (const c of pn.cells) { assert.equal(c.m, (Math.abs(c.c - 2) + 2 * c.r) % 8); assert.equal(c.face, 43 + c.m); }
});

test('TL-07: три кромки на поле 52×67,6; кромка — узор в углах и у середин сторон, без сплошной рамки по контуру', () => {
  const E = edges({r1: x => x});
  assert.deepEqual(Object.keys(E), CH);
  for (const k of CH) { assert.equal(E[k].vb, '0 0 52 67.6'); assert.ok(E[k].s.length > 200); assert.ok(!/<rect[^>]*(width="5[0-2]|width="4\d)/.test(E[k].s), k + ': в кромке нет рамки во всё лицо'); assert.ok(!/stroke-dasharray/.test(E[k].s), k + ': пунктира нет — он занят подсказкой'); }
  assert.match(page, /if \(edge\) s \+= `<use href="#e-\$\{edge\}" class="t-ed"/);
  assert.match(page, /const edgeFor = c => \{ const q = \(c\.mode === 'main' \|\| c\.mode === 'again'\) && artV >= 3 \? P\.CHAPTERS\[P\.chapterOf\(c\.lvl\)\] : null;/);
});
