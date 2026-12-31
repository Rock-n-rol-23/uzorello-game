/* Сборка карты 3.0: №3–60 и хвост «Свободные расклады» на 40 строк (ТЗ 3.0, блок A). Запуск: node tools/build-map.mjs [--write]
   Каждая строка плана: вид, класс, сколько плиток, копий узора, окно D. Инструмент перебирает раздачи (от 20 на силуэт), меряет их
   ботом-новичком (tools/measure.mjs) и берёт ту, что попала в окно на 48 партиях и осталась в нём на 400: 48 партий ошибаются на 7 п. п.
   Главная форма — tall (без неё base). Вторая форма того же расклада отличается по D не больше чем на 15 п. п. (A-07).
   Тупиков за партию не больше предела класса (A-06). Пороги не ослабляются: не нашлось раздачи — сборка падает и называет строку.
   Результат: таблица между метками map в index.html и отчёт docs/map-report.md. Замеры копятся в TILES_CACHE (файл), если он задан. */
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {PURE as P} from '../tests/pure.mjs';
import {rate} from './rate.mjs';
import {crew, sum, GAMES} from './measure.mjs';

const E = 0, M = 1, H = 2, X = 3, CLASS = ['лёгкий', 'средний', 'трудный', 'испытание'], DEAD = [1, 3, 6, 10], SURE = 400, TRY = 40;
const chapter = n => (n <= 10 ? 1 : n <= 25 ? 2 : n <= 40 ? 3 : 4);
/* окна D по главам (таблица 5.1); у №3–10 свои (таблица 5.2) */
const WIN = {2: [[0, .15], [.3, .4], [.5, .65]], 3: [[0, .2], [.4, .5], [.6, .75], [.75, .9]], 4: [[0, .25], [.5, .6], [.7, .85], [.85, 1]]};
const FIRST = {3: [2, E, 0, .1, .6], 4: [3, E, 0, .15, .6], 5: [4, M, .15, .25], 6: [5, M, .15, .25], 7: [7, E, 0, .1, .6], 8: [9, M, .2, .3], 9: [11, M, .2, .3], 10: [10, H, .4, .5]};
/* вид: mid — одно поле в двух формах, big — высокое поле и запасной вариант из общих, two и three — поля подряд, first — первый расклад из двух полей */
const PLAN = {
  11: ['mid', E, 60, 76], 12: ['first', M, 84, 84], 13: ['mid', M, 72, 76], 14: ['mid', M, 76, 84], 15: ['mid', H, 80, 84],
  16: ['mid', E, 72, 84], 17: ['big', M, 96, 96], 18: ['two', M, 108, 108], 19: ['big', M, 108, 108], 20: ['big', H, 96, 96],
  21: ['mid', E, 72, 84], 22: ['two', M, 96, 108], 23: ['big', M, 96, 96], 24: ['two', M, 96, 108], 25: ['big', H, 108, 108],
  26: ['two', E, 96, 108], 27: ['big', M, 96, 96], 28: ['big', M, 108, 120], 29: ['two', M, 96, 108], 30: ['big', H, 96, 108],
  31: ['two', E, 96, 108], 32: ['big', M, 120, 120, 6], 33: ['two', M, 120, 120, 6], 34: ['big', M, 108, 108, 6], 35: ['big', H, 120, 120],
  36: ['big', E, 96, 108], 37: ['big', M, 120, 132, 6], 38: ['two', M, 120, 132, 6], 39: ['big', M, 120, 120, 6], 40: ['big', X, 120, 132],
  41: ['two', E, 108, 120], 42: ['big', M, 120, 132, 6], 43: ['two', M, 120, 132, 6], 44: ['big', M, 108, 120, 6], 45: ['big', H, 132, 132, 6],
  46: ['big', E, 108, 120], 47: ['big', M, 144, 144, 6], 48: ['two', M, 132, 144, 6], 49: ['big', M, 144, 144, 6], 50: ['three', X, 132, 144, 6],
  51: ['big', E, 108, 120], 52: ['big', M, 144, 144, 6], 53: ['two', M, 120, 132, 6], 54: ['big', M, 120, 132, 6], 55: ['big', H, 144, 144, 6],
  56: ['two', E, 108, 120], 57: ['big', M, 132, 144, 6], 58: ['two', M, 132, 144, 6], 59: ['big', M, 144, 144, 6], 60: ['three', X, 132, 144, 6],
};
/* хвост: четыре десятка с ритмом «лёгкий, три средних, трудный», каждый десятый — испытание */
for (let n = 61; n <= 100; n++) {
  const c = n % 10 === 0 ? X : n % 5 === 0 ? H : n % 5 === 1 ? E : M, two = [1, 3, 8].includes(n % 10);
  PLAN[n] = c === X ? ['three', X, 132, 144, 6] : [two ? 'two' : 'big', c, c === E ? 108 : 120, c === E ? 132 : 144, c === E ? 4 : 6];
}
/* места на полке (таблица 5.3): с №26 на трудных третьего места нет, на испытаниях главы 4 место одно */
const capOf = (n, c) => (n >= 41 && c === X ? [1, 1] : n >= 26 && c >= H ? [2, 2] : [2, 3]);

const POS = P.SILHOUETTES.map(s => ({base: s.base ? P.parse(s.base) : null, tall: s.tall ? P.parse(s.tall) : null}));
const pos = (sil, form) => POS[sil][form], count = (sil, form) => (pos(sil, form) || []).length;
const NEW = POS.map((_, i) => i).filter(i => i > 5), MID = NEW.filter(i => POS[i].base && POS[i].tall), BIG = NEW.filter(i => !POS[i].base), OLD = [3, 4, 5];
const all = crew(), t0 = Date.now(), CACHE = process.env.TILES_CACHE, seen = CACHE && existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};
const cut = (sil, form) => { const p = pos(sil, form); return P.hashStr(JSON.stringify(p)).toString(36); };
const key = (a, form, cap, games) => [a.join(), form, cap, games, cut(a[0], form)].join(':');
/* замеры пачкой: list — [[a, form]], ответ — по партиям */
async function look(list, cap, games) {
  /* длинный замер режется на куски по 40 партий: так заняты все потоки */
  const need = list.filter(([a, form]) => !seen[key(a, form, cap, games)]), bit = games > GAMES ? 40 : games, cuts = Math.ceil(games / bit);
  const out = await all.run(need.flatMap(([a, form]) => { const q = {sil: a[0], form, faces: P.dealMap(a, form).faces, deck: 'x'}; return Array.from({length: cuts}, (_, i) => ({q, opt: {games: bit, cap, from: 1 + i * bit}})); }));
  need.forEach(([a, form], i) => { seen[key(a, form, cap, games)] = out.slice(i * cuts, (i + 1) * cuts).flat(); });
  return list.map(([a, form]) => seen[key(a, form, cap, games)]);
}
const facts = (a, form) => { const d = P.dealMap(a, form); return rate(pos(a[0], form), d.faces, d.solution, {games: 0, careful: 200, seed: P.hashStr('rate:' + d.deck)}); };

const used = new Map([[2, 1], [3, 1], [4, 1], [5, 1]]), lastAt = new Map(), taken = new Set(), rows = {}, report = [], alike = [12, 17];   /* «Кот» и «Сова» похожи ушами */
const fresh = (n, sil) => (used.get(sil) || 0) + (n - (lastAt.get(sil) ?? -9) < 4 ? 3 : 0) + (n - (lastAt.get(sil) ?? -9) < 2 ? 50 : 0);
const sums = (n, total, k, list) => {
  const out = [], go = (from, left, a) => { if (a.length === k) { if (!left) out.push(a); return; } for (let i = from; i < list.length; i++) { const c = count(list[i], 'base'); if (c <= left) go(i + 1, left - c, [...a, list[i]]); } };
  go(0, total, []);
  return out.sort((a, b) => a.reduce((s, q) => s + fresh(n, q), 0) - b.reduce((s, q) => s + fresh(n, q), 0));
};
/* раздачи набора полей в этой форме, лучшие для цели: [{ parts, D, dead }] */
async function options(sils, form, copies, cap, goal, win, limit, from = 1) {
  const lists = [];
  for (const sil of sils) {
    const kinds = Math.floor(count(sil, form) / copies), ks = Array.from({length: TRY}, (_, i) => i + from).filter(k => !taken.has([sil, kinds, k, form].join()));
    const m = await look(ks.map(k => [[sil, kinds, k], form]), cap, GAMES);
    lists.push(ks.map((k, i) => ({a: [sil, kinds, k], m: m[i]})));
  }
  let out = lists[0].map(q => ({parts: [q], m: q.m}));
  for (const l of lists.slice(1)) out = out.flatMap(o => l.map(q => ({parts: [...o.parts, q], m: o.m.map((v, i) => v + q.m[i])})));
  /* поля без единого тупика в трудном раскладе не нужны: трудность должна быть в каждом */
  return out.map(o => ({parts: o.parts, ...sum([o.m])})).filter(o => o.D >= win[0] - 1e-9 && o.D <= win[1] + 1e-9 && o.dead <= limit)
    .sort((a, b) => Math.abs(a.D - goal) - Math.abs(b.D - goal) || a.dead - b.dead);
}
/* проверка на 400 партиях и правил начала поля */
async function sure(o, form, cap, n) {
  const m = await look(o.parts.map(q => [q.a, form]), cap, SURE), x = sum(m);
  o.D4 = x.D; o.dead4 = x.dead; o.one = m.map(l => sum([l]).D); o.x = o.parts.map(q => facts(q.a, form));
  return o.x.every(f => f.dry && (n < 8 || (f.free >= 6 && f.pairs >= 2)));
}
const IN = (v, [a, b]) => v >= a - 1e-9 && v <= b + 1e-9;

const prev = {};
for (const n of [3, 4, 5, 6, 7, 8, 9, 10, ...Object.keys(PLAN).map(Number).filter(n => n > 10)]) {
  const f = FIRST[n], [type, c, lo, hi, copies = 4] = f ? ['fix', f[1], 0, 0, 4] : PLAN[n], win = f ? [f[2], f[3]] : WIN[chapter(n)][c], g0 = f && f[4] || 0, [cap, most] = capOf(n, c);
  /* цель: средние растут внутри главы, лёгкие и трудные — у середины окна */
  const mids = f || n > 60 ? null : Object.keys(PLAN).map(Number).filter(q => q <= 60 && chapter(q) === chapter(n) && PLAN[q][1] === M);
  const goal = c === E ? win[1] * .6 : mids && c === M ? win[0] + .02 + (win[1] - win[0] - .04) * mids.indexOf(n) / (mids.length - 1) : (win[0] + win[1]) / 2;
  const floor = mids && c === M && prev[chapter(n)] || 0, main = mids && c === M ? [Math.max(win[0], floor), Math.min(win[1], Math.max(goal + .03, floor + .021))] : win;
  const tries = [], fits = s => { const k = count(s, POS[s].tall ? 'tall' : 'base'); return k >= lo && k <= hi; };
  if (f) tries.push(POS[f[0]].tall ? [['tall', [f[0]]], ['base', [f[0]]]] : [['base', [f[0]]]]);
  if (type === 'mid') for (const s of MID.filter(fits)) tries.push([['tall', [s]], ['base', [s]]]);
  if (type === 'big') for (const s of BIG.filter(fits)) for (const q of [...sums(n, count(s, 'tall'), 2, [2, ...MID, ...OLD]).slice(0, 8), ...sums(n, count(s, 'tall'), 3, [2, ...MID, ...OLD]).slice(0, 4)]) tries.push([['tall', [s]], ['base', q]]);
  if (type === 'first') for (const s of MID.filter(s => count(s, 'base') === hi - 36)) tries.push([['base', [2, s]]]);
  if (type === 'two' || type === 'three') for (let t = hi; t >= lo; t -= 4) for (const q of sums(n, t, type === 'two' ? 2 : 3, [2, ...OLD, ...MID]).slice(0, 14)) tries.push(q.every(i => POS[i].tall) ? [['tall', q], ['base', q]] : [['base', q]]);
  const near = form => new Set([rows[n - 1], n === 100 ? rows[61] : null].filter(Boolean).flatMap(r => (r[2].find(q => q[0] === form) || r[2][0])[1].map(p => p[0]))), nT = near('tall'), nB = near('base');
  const cost = t => t.reduce((a, [form, sils], i) => a + sils.reduce((b, q) => b + fresh(n, q) * (i ? .3 : 1) + (!i && nT.has(q) ? 1000 : 0) + (nB.has(q) && form === 'base' ? 4000 : 0) + (alike.includes(q) && alike.some(z => z !== q && nT.has(z)) ? 40 : 0), 0) / sils.length, 0);
  const line = tries.map(t => [f ? 0 : cost(t), t]).filter(q => q[0] < 1000).sort((a, b) => a[0] - b[0]).map(q => q[1]);
  let done = null, why = {};
  const no = k => { why[k] = (why[k] || 0) + 1; };
  find: for (const from of [1, 41, 81]) for (const t of line) {
    const A = (await options(t[0][1], t[0][0], copies, cap, goal, main, DEAD[c], from)).slice(0, type === 'fix' ? 40 : 10);
    if (!A.length) { no('главной нет в окне'); continue; }
    for (const a of A) {
      if (!await sure(a, t[0][0], cap, n)) { no('начало поля'); continue; }
      if (!IN(a.D4, win) || a.dead4 > DEAD[c]) { no('на 400 вне окна'); continue; }
      if (g0 && a.x[0].g0 < g0) { no('G0'); continue; }
      const v = [{form: t[0][0], ...a}];
      if (t[1]) {
        const lim = [Math.max(0, a.D - .15), Math.min(1, a.D + .15)];
        const B = (await options(t[1][1], t[1][0], copies, cap, a.D, lim, DEAD[c], from)).slice(0, 10);
        let ok = null;
        for (const b of B) if (await sure(b, t[1][0], cap, n) && Math.abs(b.D4 - a.D4) <= .15 && b.dead4 <= DEAD[c] && !(g0 && b.x[0].g0 < g0)) { ok = b; break; }
        if (!ok) { no('вторая форма'); if (type !== 'fix') break; continue; }
        v.push({form: t[1][0], ...ok});
      }
      done = v; break find;
    }
  }
  if (!done) { console.error(`№${n}: подходящей раздачи нет (${type}, ${CLASS[c]}, окно ${win})`, why); process.exitCode = 1; continue; }
  /* поля идут от лёгкого к трудному; порядок задаёт главная форма, если поля те же */
  const order = q => q.parts.map((p, i) => ({...p, one: q.one[i], x: q.x[i]}));
  done.forEach((q, i) => {
    const l = order(q), same = i && l.map(p => p.a[0]).sort().join() === done[0].parts.map(p => p.a[0]).sort().join();
    q.parts = same ? done[0].parts.map(z => l.find(p => p.a[0] === z.a[0])) : l.sort((a, b) => a.one - b.one);
  });
  if (mids && c === M) prev[chapter(n)] = done[0].D;
  for (const q of done) for (const p of q.parts) taken.add([...p.a, q.form].join());
  for (const s of new Set(done.flatMap((q, i) => (type === 'big' && i ? [] : q.parts.map(p => p.a[0]))))) { used.set(s, (used.get(s) || 0) + 1); lastAt.set(s, n); }
  if (type === 'big') for (const p of done[1].parts) used.set(p.a[0], (used.get(p.a[0]) || 0) + .25);
  rows[n] = [c, +(c > M), done.map(q => [q.form, q.parts.map(p => p.a)]), ...(cap === 2 && most === 3 ? [] : [[cap, most]])];
  report.push({n, c, win, cap: [cap, most], v: done});
  console.log(`№${n} ${CLASS[c].padEnd(9)} ` + done.map(q => `${q.form} D ${(100 * q.D).toFixed(0)}/${(100 * q.D4).toFixed(0)} туп. ${q.dead.toFixed(1)}: ${q.parts.map(p => P.SILHOUETTES[p.a[0]].name + ' ' + count(p.a[0], q.form)).join(' + ')}`).join(' | '));
  if (CACHE) writeFileSync(CACHE, JSON.stringify(seen));
}
all.stop();

const pc = v => (100 * v).toFixed(0) + ' %', name = p => P.SILHOUETTES[p.a[0]].name, tiles = q => q.parts.reduce((a, p) => a + count(p.a[0], q.form), 0);
const list = l => l.map(r => '    ' + JSON.stringify(r)).join(',\n'), main = Array.from({length: 58}, (_, i) => rows[i + 3]), tail = Array.from({length: 40}, (_, i) => rows[61 + i]);
if (!process.exitCode) {
  const pairs = main.reduce((a, r, i) => a + tiles(report[i].v[0]) / 2, 18), gap = Math.max(...report.map(r => (r.v[1] ? Math.abs(r.v[0].D - r.v[1].D) : 0)));
  console.log(`пар в №1–60: ${pairs}, наибольшая разница форм ${pc(gap)}`);
  const md = ['# Карта 3.0: №3–60 и хвост на 40 раскладов', '', `Собрано tools/build-map.mjs, карта версии ${P.MAP_V}. D — доля партий бота-новичка, где хотя бы раз появилась карточка тупика; «туп.» — сколько таких карточек на партию; G0 — доля побед осмотрительного бота без полки (200 партий).`, '',
    `Каждая строка в своём окне на ${GAMES} партиях и на ${SURE}. Наибольшая разница между формами: ${pc(gap)}. Пар в №1–60: ${pairs}. №1 и №2 раздаются прежней формулой: D 0 %, G0 100 %.`, '',
    '| № | Класс | Окно D | Полка | Форма | Плиток | D, 48 | D, 400 | Туп., 48 | Туп., 400 | Поля: плиток, узоров, раздача, G0 |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...report.flatMap(r => r.v.map(q => `| ${r.n} | ${CLASS[r.c]} | ${pc(r.win[0])}–${pc(r.win[1])} | ${r.cap.join('–')} | ${q.form} | ${tiles(q)} | ${pc(q.D)} | ${pc(q.D4)} | ${q.dead.toFixed(1)} | ${q.dead4.toFixed(1)} | ${q.parts.map(p => `${name(p)}: ${count(p.a[0], q.form)}, ${p.a[1]}, ${p.a[2]}, ${pc(p.x.g0)}`).join('; ')} |`)), ''].join('\n');
  if (process.argv.includes('--write')) {
    const file = new URL('../index.html', import.meta.url), html = readFileSync(file, 'utf8'), re = /\/\*<map>\*\/[\s\S]*?\/\*<\/map>\*\//;
    if (!re.test(html)) throw new Error('в index.html нет меток map');
    writeFileSync(file, html.replace(re, () => `/*<map>*/\n  const MAP = [\n${list(main)}\n  ], TAIL = [\n${list(tail)}\n  ];\n  /*</map>*/`));
    writeFileSync(new URL('../docs/map-report.md', import.meta.url), md);
    console.log('таблица и отчёт записаны');
  }
}
console.log(`всего ${((Date.now() - t0) / 1000).toFixed(1)} с`);
