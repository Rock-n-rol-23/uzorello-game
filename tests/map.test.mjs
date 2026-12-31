/* Карта уровней (ТЗ 3.0, блок A), расклады из нескольких полей и инструменты оценки */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PURE as P} from './pure.mjs';
import {rate, quick, cls} from '../tools/rate.mjs';
import {crew, sum, GAMES} from '../tools/measure.mjs';
import {createHash} from 'node:crypto';

const js = o => JSON.parse(JSON.stringify(o));
const old = JSON.parse(readFileSync(new URL('./fixtures/levels-1cfebf7.json', import.meta.url), 'utf8')).decks;
const grid = (w, h, x, y, z) => Array.from({length: w * h}, (_, i) => ({x: x + 2 * (i % w), y: y + 2 * Math.floor(i / w), z}));
const REF = {
  'Изба': ['base', [...grid(7, 5, 0, 0, 0), ...grid(6, 4, 1, 1, 1), ...grid(3, 3, 4, 2, 2), ...grid(2, 2, 5, 3, 3)]],
  'Печь': ['base', [...grid(7, 5, 0, 0, 0), ...grid(6, 4, 1, 1, 1), ...grid(5, 3, 2, 2, 2), ...grid(4, 2, 3, 3, 3), {x: 5, y: 4, z: 4}, {x: 7, y: 4, z: 4}]],
  'Колокольня': ['tall', [...grid(7, 8, 0, 0, 0), ...grid(6, 5, 1, 3, 1), ...grid(5, 2, 2, 6, 2)]],
  'Терем': ['tall', [...grid(7, 8, 0, 0, 0), ...grid(6, 7, 1, 1, 1), ...grid(5, 4, 2, 4, 2), {x: 5, y: 7, z: 3}, {x: 7, y: 7, z: 3}]],
  'Собор': ['tall', [...grid(7, 8, 0, 0, 0), ...grid(6, 7, 1, 1, 1), ...grid(5, 6, 2, 2, 2), ...grid(4, 3, 3, 5, 3), {x: 5, y: 6, z: 4}, {x: 7, y: 6, z: 4}, {x: 5, y: 8, z: 4}, {x: 7, y: 8, z: 4}]],
};

test('T-B1: №1–7 раздаются так же, как в сборке 1cfebf7, обе версии №4 тоже; прежний круг до №16 цел', () => {
  assert.equal(Object.keys(old).length, 23);
  for (const [key, faces] of Object.entries(old)) {
    const [deck, form] = key.split('/'), [, n, pilot] = deck.split(':'), d = P.dealMain(+n, form, !!pilot);
    assert.equal(d.tiles.map(t => t.face).join(), faces, key);
    if (+n < 8) { const q = P.dealParts(+n, form, {pilot: !!pilot, ver: 2}); assert.equal(q.length, 1); assert.equal(q[0].faces.join(), faces, key); assert.equal(q[0].deck, deck); }
  }
});
test('T-A5: опорные карты приложения А проходят проверку и раздаются', () => {
  for (const [name, [form, pos]] of Object.entries(REF)) {
    assert.deepEqual(P.check(pos, form), [], name);
    for (let i = 0; i < 20; i++) assert.ok(P.deal(pos, pos.length / 4, i, form), name);
  }
  assert.deepEqual(Object.values(REF).map(([, p]) => p.length), [72, 84, 96, 120, 144]);
});
test('общий набор узоров: семь узоров панно в него не входят', () => {
  assert.equal(P.POOL.length, P.BASE_FACES - 7); for (const m of P.ORDER) assert.ok(!P.POOL.includes(m));
});
test('раздача карты: расстановка пар не зависит от соли, узоры из общего набора, решение разбирает поле', () => {
  const a = P.dealMap([5, 17, 3], 'tall'), b = P.dealMap([5, 17, 3], 'tall', '77'), form = f => P.scheme({tiles: f.map(face => ({face}))});
  assert.equal(form(a.faces), form(b.faces)); assert.notEqual(a.faces.join(), b.faces.join()); assert.notEqual(a.deck, b.deck);
  assert.ok(a.faces.every(f => P.POOL.includes(f))); assert.equal(new Set(a.faces).size, 17);
  assert.ok(P.cleared(P.run(P.startPart(a), a.solution.map(([x, y]) => ({t: 'pair', a: x, b: y})))));
});

/* партия из трёх полей: первое пройдено, на втором сделано несколько ходов */
const three = () => {
  const list = [P.dealMap([4, 15, 1], 'base'), P.dealMap([5, 17, 2], 'base'), P.dealMap([4, 15, 9], 'base')].map(({solution, ...q}) => q), s0 = P.startPart(list[1]);
  let s = s0; for (let i = 0; i < 4; i++) { const p = P.pairs(s)[0]; s = P.pair(s, ...p); }
  s = P.shelve(s, s.tiles.findIndex((_, i) => !s.gone[i] && P.free(s.tiles, s.gone, i)));
  return {c: {mode: 'main', id: 'x1', deck: list[1].deck, sil: 5, lvl: 60, ms: 5000, h: 2, u: 1, multi: {i: 1, list, res: [{e: 2, m: 3, s: 1, f: 0, c: 0, h: 3, u: 1, r: 1, t: 4000}]}, r: 1, rv: 3}, s};
};
test('T-A3 (запись): партия из трёх полей читается обратно целиком, отмена работает', () => {
  const {c, s} = three(), back = P.restoreGame(js(P.packGame(c, s)));
  assert.ok(back); assert.deepEqual(back.c, c);
  assert.deepEqual(back.state.gone, s.gone); assert.deepEqual(back.state.shelf, s.shelf); assert.deepEqual(P.undo(back.state).shelf, []);
});
test('порча списка полей не губит партию: текущее поле открывается обычной партией', () => {
  const {c, s} = three(), ok = js(P.packGame(c, s));
  for (const f of [o => { o.multi.i = 5; }, o => { o.multi.i = 0; }, o => { o.multi.res = []; }, o => { o.multi.list.length = 1; }, o => { o.multi.list[2].faces[0] = 99; }, o => { o.multi.list[1].faces.reverse(); },
    o => { o.multi.list[0].sil = 'x'; }, o => { o.multi = 'x'; }, o => { o.multi.list.push(o.multi.list[0]); }, o => { o.multi.res = [null]; }]) {
    const o = js(ok); f(o); const back = P.restoreGame(o);
    assert.ok(back, String(f)); assert.equal(back.c.multi, undefined, String(f)); assert.deepEqual(back.state.gone, s.gone);
  }
});
test('оценка раздач: повтор даёт те же числа, другое зерно — в пределах 3 п. п. на 4000 партий (T-B3)', () => {
  const d = P.dealMain(6, 'base'), f = d.tiles.map(t => t.face), a = rate(d.tiles, f, d.solution, {games: 4000, careful: 200}), b = rate(d.tiles, f, d.solution, {games: 4000, careful: 200, seed: 9});
  assert.deepEqual(rate(d.tiles, f, d.solution, {games: 4000, careful: 200}), a);
  assert.ok(Math.abs(a.r2 - b.r2) <= .03, a.r2 + ' и ' + b.r2); assert.equal(a.dry, true); assert.equal(a.pairs, P.pairs(P.start(d)).length);
  assert.ok(Math.abs(a.r2 - .72) < .04, 'в ТЗ у №6 72 %: ' + a.r2);
});
test('порог классов: 85, 60 и 30 %', () => { assert.deepEqual([1, .85, .849, .6, .599, .3, .299, 0].map(cls), [0, 0, 1, 1, 2, 2, 3, 3]); });

/* ---------- карта 3.0: №3–60 и хвост на 40 раскладов (ТЗ 3.0, таблицы 5.1–5.3) */
const ALL = Array.from({length: 98}, (_, i) => i + 3), WIN = [[320, 568, 1], [360, 640, 1], [375, 667, 1], [390, 844, 1], [430, 932, 1], [844, 390, 1], [1280, 720, 0], [1440, 900, 0]];
const size = (n, form) => P.dealParts(n, form).reduce((a, q) => a + q.faces.length, 0), forms = n => P.mapLevel(n).variants.map(v => v.form), main = n => forms(n)[0];
/* окна D по главам и классам; у №3–10 свои */
const FIRST = {3: [0, .1], 4: [0, .15], 5: [.15, .25], 6: [.15, .25], 7: [0, .1], 8: [.2, .3], 9: [.2, .3], 10: [.4, .5]};
const CH = [null, [[0, .15], [.3, .4], [.5, .65]], [[0, .2], [.4, .5], [.6, .75], [.75, .9]], [[0, .25], [.5, .6], [.7, .85], [.85, 1]]], LIMIT = [1, 3, 6, 10];
const winOf = n => FIRST[n] || CH[Math.min(3, P.chapterOf(n))][P.mapLevel(n).cls];
test('A-13: карта версии 2 (сборка 7ff95e2) не изменилась', () => {
  const all = Array.from({length: 73}, (_, i) => i + 8).map(n => [n, P.mapLevel(n, 2).cls, P.mapLevel(n, 2).variants.map(v => [v.form, v.list])]);
  assert.equal(createHash('sha256').update(JSON.stringify(all)).digest('hex').slice(0, 16), 'd5022d1f3b95a5fd');
  assert.equal(P.mapLevel(7, 2).old, true); assert.deepEqual(P.mapLevel(40, 2).cap, [2, 3]);
});
test('A-10: ритм — лёгкий, три средних, трудный; первый расклад главы лёгкий; испытания №40, №50, №60 и каждый десятый в хвосте', () => {
  for (const n of ALL.filter(n => n > 10)) { const {cls: c, hard, old: o} = P.mapLevel(n), k = n % 5; assert.equal(o, false); assert.equal(hard, k === 0, '№' + n); assert.equal(c, k === 1 ? 0 : k ? 1 : n >= 40 && n % 10 === 0 ? 3 : 2, '№' + n); }
  assert.deepEqual([3, 4, 5, 6, 7, 8, 9, 10].map(n => P.mapLevel(n).cls), [0, 0, 1, 1, 0, 1, 1, 2]);
  assert.deepEqual([1, 2].map(n => P.mapLevel(n).old), [true, true]);
});
test('T-03, A-08: размеры №1–10 и спад между соседними не больше 16 плиток', () => {
  const s = Array.from({length: 10}, (_, i) => size(i + 1, main(i + 1))); assert.deepEqual(s, [12, 24, 36, 48, 60, 68, 60, 72, 76, 72]);
  assert.deepEqual([3, 4, 5, 6, 7, 8, 9, 10].map(n => P.SILHOUETTES[P.dealParts(n, main(n))[0].sil].name), ['Ромб', 'Башни', 'Крепость', 'Курган', 'Ладья', 'Корона', 'Щит', 'Ворота']);
});
test('таблица 5.3: размеры глав, шесть копий узора с №31 на средних, полка на трудных и испытаниях', () => {
  for (const n of ALL.filter(n => n > 10)) {
    const L = P.mapLevel(n), c = L.cls, [lo, hi] = n < 26 ? [60, 108] : n < 41 ? [96, 132] : [108, 144];
    for (const v of L.variants) {
      const s = size(n, v.form); assert.ok(s >= lo && s <= hi && s % 4 === 0, `№${n} ${v.form}: ${s}`);
      const six = n > 30 && c === 1 || n > 40 && c > 0;
      for (const [sil, kinds] of v.list) { const m = P.parse(P.SILHOUETTES[sil][v.form]).length; assert.equal(kinds, Math.floor(m / (six ? 6 : 4)), `№${n} ${v.form}`); }
    }
    assert.deepEqual(L.cap, n > 40 && c === 3 ? [1, 1] : n > 25 && c > 1 ? [2, 2] : [2, 3], '№' + n);
  }
  assert.deepEqual([12, 50, 60].map(n => P.dealParts(n, main(n)).length), [2, 3, 3]);
});
/* отчёт инструмента: столбцы № | класс | окно | полка | форма | плиток | D 48 | D 400 | тупиков 48 | 400 | поля */
const report = () => readFileSync(new URL('../docs/map-report.md', import.meta.url), 'utf8').split('\n').filter(l => /^\| \d/.test(l)).map(l => l.split('|').map(x => x.trim()).slice(1, -1));
test('T-02, A-05–A-07: каждая строка в своём окне, тупиков не больше предела, формы расходятся не больше чем на 15 п. п.; замер повторяется', async () => {
  const rows = report(), num = s => parseFloat(s) / 100, c = crew(6), jobs = ALL.flatMap(n => P.mapLevel(n).variants.map(v => ({n, form: v.form, list: P.dealParts(n, v.form), cap: P.mapLevel(n).cap[0]})));
  const res = await c.run(jobs.flatMap(j => j.list.map(q => ({q, opt: {games: GAMES, cap: j.cap}})))); c.stop();
  let i = 0; const D = {};
  for (const j of jobs) {
    const x = sum(j.list.map(() => res[i++])), r = rows.find(q => +q[0] === j.n && q[4] === j.form), [lo, hi] = winOf(j.n), who = `№${j.n} ${j.form}`;
    assert.ok(r, who); assert.ok(Math.abs(num(r[6]) - x.D) < .006, `${who}: в отчёте ${r[6]}, замер ${x.D}`); assert.equal(+r[5], j.list.reduce((a, q) => a + q.faces.length, 0), who);
    j.list.forEach(q => assert.ok(r[10].includes(P.SILHOUETTES[q.sil].name), who));
    assert.ok(x.dead <= LIMIT[P.mapLevel(j.n).cls], `${who}: тупиков ${x.dead}`); assert.ok(+r[9] <= LIMIT[P.mapLevel(j.n).cls], who);
    if (D[j.n] == null) { D[j.n] = x.D; for (const v of [x.D, num(r[7])]) assert.ok(v >= lo - .006 && v <= hi + .006, `${who}: ${v} вне ${lo}–${hi}`); } else assert.ok(Math.abs(D[j.n] - x.D) <= .15 + 1e-9, `${who}: ${x.D} и ${D[j.n]}`);
  }
  /* A-10: средние внутри главы не убывают */
  for (const [a, b] of [[11, 25], [26, 40], [41, 60]]) { const m = ALL.filter(n => n >= a && n <= b && P.mapLevel(n).cls === 1).map(n => D[n]); m.forEach((v, k) => assert.ok(!k || v >= m[k - 1] - 1e-9, `средние №${a}–${b}: ${m}`)); assert.ok(m[m.length - 1] > m[0]); }
  /* G0 у первых раскладов не ниже 60 % */
  for (const n of [3, 4, 7]) for (const r of rows.filter(q => +q[0] === n)) assert.ok(parseInt(r[10].split(', ').pop()) >= 60, `№${n}: G0 ${r[10]}`);
});
test('A-12: после №60 сорок раскладов без повторов, потом те же раздачи с другими рисунками', () => {
  const key = n => JSON.stringify(P.mapLevel(n).variants[0].list), tail = Array.from({length: 40}, (_, i) => key(61 + i)), before = new Set(Array.from({length: 58}, (_, i) => key(i + 3)));
  assert.equal(new Set(tail).size, 40); assert.ok(tail.every(k => !before.has(k))); assert.equal(key(101), key(61)); assert.notEqual(P.dealParts(101, main(101))[0].faces.join(), P.dealParts(61, main(61))[0].faces.join());
});
test('T-B6: силуэт не идёт два раза подряд ни в одной форме, и после №60, и когда хвост начинается заново', () => {
  for (const f of ['tall', 'base']) for (let n = 3; n < 145; n++) { const a = P.dealParts(n, f).map(q => q.sil), b = P.dealParts(n + 1, f).map(q => q.sil); assert.ok(!a.some(s => b.includes(s)), `№${n} и №${n + 1} (${f}): ${a} и ${b}`); }
});
test('каждая раздача карты решается без полки, узоры из общего набора, число узоров как в таблице', () => {
  for (const n of ALL) for (const v of P.mapLevel(n).variants) v.list.forEach(p => { const d = P.dealMap(p, v.form); assert.ok(P.cleared(P.run(P.startPart(d), d.solution.map(([a, b]) => ({t: 'pair', a, b})))), `№${n}`); assert.equal(new Set(d.faces).size, p[1]); assert.ok(d.faces.every(q => P.POOL.includes(q))); });
});
test('T-A2: на каждом контрольном окне у каждого уровня карты плитка не уже 40 пикселей', () => {
  const bad = []; for (const n of ALL) for (const [w, h, ph] of WIN) { const f = P.pickVariant(n, w, h, !!ph), r = P.fitShape(w, h, P.BOXES[f], !!ph); if (r.T < 40) bad.push(`№${n} ${w}×${h} ${f} ${r.T.toFixed(1)}`); }
  assert.deepEqual(bad, []);
});
test('T-B3: повтор оценки у трёх раздач карты в пределах 3 п. п.', () => {
  for (const n of [15, 40, 49]) { const v = P.mapLevel(n).variants[0], d = P.dealMap(v.list[0], v.form), pos = P.startPart(d).tiles, [a, b] = [5, 6].map(k => quick(pos, d.faces, 4000, k)); assert.ok(Math.abs(a - b) <= .03, `№${n}: ${a} и ${b}`); }
});
test('T-A1: новые силуэты чисты и раздаются 200 раз из 200, плиток кратно четырём', () => {
  P.SILHOUETTES.slice(6).forEach(s => { for (const f of ['base', 'tall']) if (s[f]) { const p = P.parse(s[f]); assert.deepEqual(P.check(p, f), [], s.name); assert.equal(p.length % 4, 0); for (let k = 0; k < 200; k++) assert.ok(P.deal(p, Math.min(36, p.length / 4), k * 7919 + 1, f), `${s.name} ${f} ${k}`); } });
});
test('свободная на старте плитка новых силуэтов видна: соседние стопки закрывают не больше 22 % лица', () => {
  const H = 1.3, at = p => [p.x / 2 - .043 * p.z, p.y / 2 * H - .13 * p.z], N = 24;
  P.SILHOUETTES.slice(6).forEach(s => { for (const f of ['base', 'tall']) if (s[f]) { const p = P.parse(s[f]), gone = p.map(() => false); p.forEach((a, i) => {
    if (!P.free(p, gone, i)) return; const [ax, ay] = at(a), up = p.filter(q => q.z > a.z).map(at); let hid = 0;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { const x = ax + (c + .5) / N, y = ay + (r + .5) / N * H; if (up.some(([bx, by]) => x > bx && x < bx + 1 && y > by && y < by + H + .13)) hid++; }
    assert.ok(hid / N / N <= .22, `${s.name} ${f} (${a.x},${a.y},${a.z}): ${Math.round(100 * hid / N / N)} %`);
  }); } });
});
test('трудный расклад с непрочитанным списком полей печати не даёт, третье место полки переживает смену поля', () => {
  const list = P.dealParts(60, 'tall').map(q => ({...q})), c = {mode: 'main', id: 'x2', deck: list[0].deck, sil: list[0].sil, lvl: 60, ms: 0, multi: {i: 0, list, res: []}}, o = js(P.packGame(c, P.startPart(list[0])));
  assert.equal(P.isHard(P.restoreGame(o).c), true);
  o.multi.list[2].faces[0] = 99; const b = P.restoreGame(o); assert.equal(b.c.cut, true); assert.equal(P.isHard(b.c), false); assert.equal(P.restoreGame(js(P.packGame(b.c, b.state))).c.cut, true);
  const n = {...c, deck: list[1].deck, sil: list[1].sil, multi: {i: 1, list, res: [{s: 0, f: 0, c: 1, h: 0, u: 0, t: 1}]}}; assert.equal(P.restoreGame(js(P.packGame(n, P.widen(P.startPart(list[1]))))).state.cap, 3);
});
test('список полей пропал или стал короче: пометка cut и никакой печати', () => {
  const list = P.dealParts(60, 'tall').map(q => ({...q})), c = {mode: 'main', id: 'x3', deck: list[0].deck, sil: list[0].sil, lvl: 60, ms: 0, multi: {i: 0, list, res: []}}, rec = () => js(P.packGame(c, P.startPart(list[0])));
  const spoil = [o => { o.multi = null; }, o => { delete o.multi; }, o => { o.multi.list.pop(); }];
  spoil.forEach((f, i) => { const o = rec(); f(o); const b = P.restoreGame(o); assert.equal(b.c.cut, true, 'порча ' + i); assert.equal(P.isHard(b.c), false, 'порча ' + i); });
  assert.equal(P.restoreGame(rec()).c.cut, undefined);
  const one = P.dealParts(9, 'tall')[0]; assert.equal(P.restoreGame(js(P.packGame({mode: 'main', id: 'x4', deck: one.deck, sil: one.sil, lvl: 9, ms: 0}, P.startPart(one)))).c.cut, undefined);
});
test('место полки, открытое на первом поле, в итогах считается один раз', () => {
  const list = P.dealParts(60, 'tall'), wide = P.widen(P.startPart(list[1])), r = c => ({s: 0, f: 0, c, h: 0, u: 0, t: 1});
  assert.equal(P.partResult(wide, {multi: {i: 1, list, res: [r(1)]}}).c, 0);
  assert.equal(P.partResult(wide, {multi: {i: 1, list, res: [r(0)]}}).c, 1);
  assert.equal(P.partResult(wide, {}).c, 1);
});
