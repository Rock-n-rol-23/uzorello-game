/* Подбор раздач по W и V (ТЗ 3.2, блок MP). Расчёт — tools/wv-lib.mjs, справка — node tools/wv.mjs --help.
   index.html только читается: строки карты печатаются и пишутся в отчёт, в игру их переносит человек. */
import {readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync} from 'node:fs';
import {execSync} from 'node:child_process';
import {parseArgs} from 'node:util';
import {PURE as P} from '../tests/pure.mjs';
import {crew, levelW, levelV, place, seedOf, BOT_RU, NODES} from './wv-lib.mjs';

const HELP = `Замеры W и V и подбор раздач карты (ТЗ 3.2, §5)

  node tools/wv.mjs --control                      таблица приложения Б: №3–60, полка 3/2/1, новичок и вдумчивый
  node tools/wv.mjs --series                       таблица Ж.1: стратегия серий на №3–10, те же зёрна, 10 000 партий
  node tools/wv.mjs --forms 3-60                   разница W вдумчивого между tall и base при равной полке (MP-05)
  node tools/wv.mjs --level 8 --slots 2 --games 1000          W трёх ботов на раздаче карты, все формы
  node tools/wv.mjs --level 6-10 --v 400                      то же и V по 400 попыткам
  node tools/wv.mjs --find --sil 9 --form tall --kinds 18 --copies 4 --class 1 --chapter 1
                                                   перебор раздач силуэта по окнам класса и главы
  node tools/wv.mjs --candidates 6-10              кандидат карты 4: готовые строки и отчёт по каждой
  node tools/wv.mjs --report                       собрать docs/wv-report.md из сохранённых прогонов docs/wv/*.json

  --games N    партий на замер W (1000)            --v N       попыток на замер V (--level: 0, подбор: 48, затем 400)
  --slots N    мест на полке (по классу)           --returns N запас возвратов (по классу)
  --form F     tall или base (все доступные)       --deals N   сколько раздач перебрать (не меньше 40)
  --sil N      номер силуэта или его название      --class N   0 лёгкий, 1 средний, 2 трудный, 3 испытание
  --ver N      приставка ключа раздачи (3; у кандидатов 4)   --number N  номер расклада: с №8 на старте нужно 6 свободных плиток и 2 пары
  --label S    метка прогона, входит в зерно       --jobs N    потоков                 --dry       не писать файлы

  Зерно партии: PURE.hashStr('wv:метка:ключ раздачи:места:бот:номер партии'), дальше PURE.rng. Итог не зависит от числа потоков.`;

const {values: o} = parseArgs({options: {help: {type: 'boolean'}, control: {type: 'boolean'}, series: {type: 'boolean'}, forms: {type: 'string'}, level: {type: 'string'}, find: {type: 'boolean'},
  candidates: {type: 'string'}, report: {type: 'boolean'}, dry: {type: 'boolean'}, games: {type: 'string'}, v: {type: 'string'}, slots: {type: 'string'}, returns: {type: 'string'}, form: {type: 'string'},
  deals: {type: 'string'}, sil: {type: 'string'}, kinds: {type: 'string'}, copies: {type: 'string'}, class: {type: 'string'}, chapter: {type: 'string'}, ver: {type: 'string'}, number: {type: 'string'}, label: {type: 'string'}, jobs: {type: 'string'}}});
const die = t => { console.error(t); process.exit(2); };
const num = (k, d, lo = 0, hi = 1e6) => { if (o[k] == null) return d; const v = Number(o[k]); if (!Number.isInteger(v) || v < lo || v > hi) die(`--${k}: нужно целое число от ${lo} до ${hi}`); return v; };
const range = (s, k) => { const m = /^(\d+)(?:-(\d+))?$/.exec(s); if (!m) die(`--${k}: номер или диапазон, например 6-10`); const a = +m[1], b = +(m[2] ?? a); if (a < 1 || b < a || b > 100) die(`--${k}: номера от 1 до 100 по возрастанию`); return Array.from({length: b - a + 1}, (_, i) => a + i); };
if (o.form && !['tall', 'base'].includes(o.form)) die('--form: tall или base');

/* ---------- окна §5.1 и §5.2 ---------- */
const CLASS = ['лёгкий', 'средний', 'трудный', 'испытание'], chapterOf = n => (n <= 10 ? 1 : n <= 25 ? 2 : n <= 40 ? 3 : 4);
const slotsFor = (cls, ch) => (cls < 2 || (cls === 2 && ch === 1) ? 2 : 1), returnsFor = cls => [3, 2, 1, 0][cls];
const windows = (cls, ch) => {
  const W = cls === 0 ? {t: [.97, 1], n: [.75, 1]}
    : cls === 1 ? [{t: [.9, 1], n: [.6, .85]}, {t: [.88, .97], n: [.5, .8]}, {t: [.8, .92], n: [.35, .7]}, {t: [.72, .88], n: [.25, .6]}][ch - 1]
    : cls === 2 ? (ch === 1 ? {t: [.9, 1], n: [.45, .65]} : {t: [.55, .75], n: [.1, .4]})
    : {t: [.35, .55], n: [.05, .25]};
  return {...W, v: cls === 0 ? [.9, 1] : cls === 1 ? [.65, .9] : cls === 2 ? (ch === 1 ? [.55, .85] : [.2, .45]) : null};
};

/* ---------- общее ---------- */
const pc = (v, d = 1) => (100 * v).toFixed(d).replace('.', ','), ci = ([a, b]) => `${pc(a)}–${pc(b)}`, win = w => (w[1] >= 1 ? `от ${pc(w[0], 0)}` : `${pc(w[0], 0)}–${pc(w[1], 0)}`);
const PLACE = {in: 'в окне', out: 'вне окна', edge: 'пограничный'}, name = sil => P.SILHOUETTES[sil].name;
const tilesOf = q => P.startPart(q).tiles, root = new URL('../', import.meta.url);
const git = c => { try { return execSync('git ' + c, {cwd: root, stdio: ['ignore', 'pipe', 'ignore']}).toString().trim(); } catch { return '?'; } };
/* отпечаток правил: меняется, только если изменились раздача, ходы, решатель, силуэты или семьи */
const RULES = P.hashStr([P.deal, P.dealMap, P.free, P.pair, P.shelve, P.pairs, P.solve, P.rng, P.hashStr].join('\n') + JSON.stringify([P.SILHOUETTES, P.FAMILY, P.POOL])).toString(36);
const t0 = Date.now(), JOBS = num('jobs', undefined, 1, 64), GAMES = num('games', 1000, 1);
let team; const go = jobs => (team ||= crew(JOBS)).run(jobs);
const meta = extra => ({at: new Date().toISOString(), git: git('rev-parse --short HEAD'), rules: RULES, map: P.MAP_V, nodes: NODES, command: 'node tools/wv.mjs ' + process.argv.slice(2).join(' '), ...extra});
const save = (file, data) => {
  data.seconds = +((Date.now() - t0) / 1000).toFixed(1);
  if (!o.dry) { mkdirSync(new URL('docs/wv/', root), {recursive: true}); writeFileSync(new URL(`docs/wv/${file}.json`, root), JSON.stringify(data, null, 1) + '\n'); console.log(`записано docs/wv/${file}.json`); }
  console.log(`всего ${data.seconds} с`);
};
const jobW = (q, slots, bot, games, label) => ({kind: 'W', tiles: tilesOf(q), deck: q.deck, slots, bot, games, label});
const jobV = (q, slots, games, label, from = 1) => ({kind: 'V', tiles: tilesOf(q), deck: q.deck, slots, games, label, from});
/* W расклада: cells — [{parts, slots, bot}] */
async function manyW(cells, games, label) {
  const out = await go(cells.flatMap(c => c.parts.map(q => jobW(q, c.slots, c.bot, games, label)))); let i = 0;
  return cells.map(c => levelW(out.slice(i, i += c.parts.length)));
}
async function manyV(cells, games, label) {
  const out = await go(cells.flatMap(c => c.parts.map(q => jobV(q, c.slots, games, label)))); let i = 0;
  return cells.map(c => levelV(out.slice(i, i += c.parts.length), c.returns));
}

/* ---------- приложение Б ---------- */
const SPEC = new URL('docs/tz/2026-12-24-Uzorello-TZ-3.2.md', root);
const specB = () => { const t = readFileSync(SPEC, 'utf8').split('## Приложение Б')[1].split('\n## ')[0], out = [];
  for (const m of t.matchAll(/^\| (\d+) \| (\S+) \| (\d+) \| (\d) \| (\d+) \/ (\d+) \/ (\d+) \| (\d+) \/ (\d+) \/ (\d+) \|/gm)) out.push({n: +m[1], cls: m[2], tiles: +m[3], novice: m.slice(5, 8).map(Number), thoughtful: m.slice(8, 11).map(Number)});
  return out; };
async function control() {
  const label = o.label ?? '', rows = specB(), cells = [];
  if (rows.length !== 58) die(`в приложении Б прочитано строк: ${rows.length}, ожидалось 58`);
  for (const r of rows) {
    const v = P.mapLevel(r.n, 3).variants, form = (v.find(q => q.form === 'tall') || v[0]).form, parts = P.dealParts(r.n, form, {ver: 3}), size = parts.reduce((a, q) => a + q.faces.length, 0);
    if (size !== r.tiles) die(`№${r.n}: плиток ${size}, в приложении ${r.tiles}`);
    for (const bot of ['novice', 'thoughtful']) [3, 2, 1].forEach((slots, i) => cells.push({n: r.n, form, parts, bot, slots, ref: r[bot][i]}));
  }
  const res = await manyW(cells, GAMES, label);
  cells.forEach((c, i) => { c.W = res[i].W; c.d = 100 * c.W - c.ref; });
  const miss = cells.filter(c => Math.abs(c.d) > 5 + 1e-9);
  /* расхождение повторяется на десятикратной выборке: видно, шум это или другая раздача */
  const again = await manyW(miss, GAMES * 10, label + '+'); miss.forEach((c, i) => { c.W10 = again[i].W; c.d10 = 100 * c.W10 - c.ref; });
  console.log('№   форма  новичок 3/2/1 (ТЗ)                    вдумчивый 3/2/1 (ТЗ)');
  for (const r of rows) { const l = cells.filter(c => c.n === r.n), s = b => l.filter(c => c.bot === b).map(c => `${pc(c.W).padStart(5)} (${String(c.ref).padStart(3)})${Math.abs(c.d) > 5 ? '!' : ' '}`).join(' '); console.log(`${String(r.n).padEnd(3)} ${l[0].form.padEnd(5)} ${s('novice')}   ${s('thoughtful')}`); }
  const okRows = rows.filter(r => !miss.some(c => c.n === r.n)).length, abs = cells.map(c => Math.abs(c.d));
  console.log(`\nв допуске ±5 п.п.: значений ${cells.length - miss.length} из ${cells.length}, строк ${okRows} из ${rows.length}; среднее отклонение ${(abs.reduce((a, v) => a + v, 0) / abs.length).toFixed(2)} п.п.`);
  for (const c of miss) console.log(`№${c.n} ${BOT_RU[c.bot]}, мест ${c.slots}: ${pc(c.W)} против ${c.ref} (${c.d.toFixed(1)}); на ${GAMES * 10} партиях ${pc(c.W10)} (${c.d10.toFixed(1)}); раздача ${c.parts.map(q => q.deck).join(' + ')}, зерно партии 1: ${c.parts.map(q => seedOf(label, q.deck, c.slots, c.bot, 1)).join(' + ')}`);
  save('control', {...meta({label, games: GAMES}), ok: cells.length - miss.length, total: cells.length, okRows, rows: rows.length, mean: abs.reduce((a, v) => a + v, 0) / abs.length, bias: cells.reduce((a, c) => a + c.d, 0) / cells.length,
    cells: cells.map(({parts, ...c}) => ({...c, decks: parts.map(q => q.deck), seed1: parts.map(q => seedOf(label, q.deck, c.slots, c.bot, 1))}))});
}

/* ---------- приложение Ж.1 ---------- */
async function series() {
  const t = readFileSync(SPEC, 'utf8').split('### Ж.1')[1].split('### Ж.2')[0], dec = s => +s.replace(',', '.'), ref = {};
  for (const m of t.matchAll(/^\| (\d+) \| ([\d,]+)% \| ([\d,]+)% \| [^|]+ \| ([\d,]+)% → ([\d,]+)% \|/gm)) ref[m[1]] = m.slice(2).map(dec);
  const ns = Object.keys(ref).map(Number), jobs = ns.flatMap(n => { const q = P.dealParts(n, P.pickVariant(n, 360, 640, true, 3), {ver: 3})[0];
    return ['novice', 'series'].map(bot => ({...jobW(q, 2, bot, 10000, ''), from: 0, seeds: 20261224 + 50000 * n})); });
  const r = await go(jobs), rows = ns.map((n, i) => { const [a, b] = [r[2 * i], r[2 * i + 1]]; return {n, deck: jobs[2 * i].deck, now: [a.wins / 100, b.wins / 100, 100 * a.long / a.wins, 100 * b.long / b.wins], ref: ref[n]}; });
  for (const q of rows) console.log(`№${String(q.n).padEnd(3)} ${q.deck.padEnd(16)} победы А ${q.now[0].toFixed(2)} (${q.ref[0]}), Б ${q.now[1].toFixed(2)} (${q.ref[1]}); с серией ≥3: А ${q.now[2].toFixed(1)} (${q.ref[2]}), Б ${q.now[3].toFixed(1)} (${q.ref[3]})`);
  save('series', {...meta({games: 10000}), rows});
}

/* ---------- MP-05: разница форм ---------- */
async function forms() {
  const label = o.label ?? '', rows = range(o.forms, 'forms').map(n => { const L = P.mapLevel(n), slots = num('slots', L.cap[0], 1, 3); return {n, slots, cls: L.cls, v: L.variants.map(q => ({form: q.form, parts: P.dealParts(n, q.form)}))}; });
  const res = await manyW(rows.flatMap(r => r.v.map(q => ({parts: q.parts, slots: r.slots, bot: 'thoughtful'}))), GAMES, label); let i = 0;
  const out = rows.map(r => { const w = Object.fromEntries(r.v.map(q => [q.form, {W: res[i].W, ci: res[i++].ci}])); return {n: r.n, slots: r.slots, ...w, gap: w.tall && w.base ? Math.abs(w.tall.W - w.base.W) : null}; });
  for (const r of out) console.log(`№${String(r.n).padEnd(3)} мест ${r.slots}  tall ${r.tall ? pc(r.tall.W).padStart(5) : ' нет '}  base ${r.base ? pc(r.base.W).padStart(5) : ' нет '}  ${r.gap == null ? 'вторая форма отсутствует' : `разница ${pc(r.gap)} п.п.${r.gap > .1 ? '  ← больше 10' : ''}`}`);
  const two = out.filter(r => r.gap != null); console.log(`пар форм ${two.length}, больше 10 п.п.: ${two.filter(r => r.gap > .1).length}`);
  save('forms', {...meta({label, games: GAMES}), rows: out});
}

/* ---------- одна раздача карты ---------- */
const facts = d => { const s = P.startPart(d), end = P.run(s, d.solution.map(([a, b]) => ({t: 'pair', a, b}))); return {tiles: d.faces.length, solved: !!end && P.cleared(end), solution: d.solution.length, free: s.tiles.filter((t, i) => P.free(s.tiles, s.gone, i)).length, pairs: P.pairs(s).length}; };
async function level() {
  const label = o.label ?? '', V = num('v', 0, 0), out = [];
  for (const n of range(o.level, 'level')) {
    const L = P.mapLevel(n), ch = chapterOf(n), cls = L.cls, w = cls == null ? null : windows(cls, ch), slots = num('slots', cls == null ? 2 : slotsFor(cls, ch), 1, 3), returns = num('returns', cls == null ? 3 : returnsFor(cls), 0, 99);
    const vs = L.variants.filter(q => !o.form || q.form === o.form); if (!vs.length) die(`№${n}: формы ${o.form} нет`);
    for (const v of vs) {
      const parts = P.dealParts(n, v.form), [N, T, S] = await manyW(['novice', 'thoughtful', 'series'].map(bot => ({parts, slots, bot})), GAMES, label), vv = V ? (await manyV([{parts, slots, returns}], V, label))[0] : null;
      console.log(`№${n} ${v.form}, ${cls == null ? 'обучение' : CLASS[cls]}, плиток ${parts.map(q => q.faces.length).join('+')}, мест ${slots}, ${parts.map(q => q.deck).join(' + ')}`);
      for (const [b, q, z] of [['novice', N, w?.n], ['thoughtful', T, w?.t], ['series', S, null]]) console.log(`   W ${BOT_RU[b].padEnd(9)} ${pc(q.W).padStart(5)}  [${ci(q.ci)}]${z ? `  окно ${win(z)}: ${PLACE[place(q.ci, z)]}` : ''}  побед с серией от трёх ${pc(q.long)}`);
      if (vv) console.log(`   V до ${returns} возвратов ${pc(vv.V)}  [${ci(vv.ci)}]${w?.v ? `  окно ${win(w.v)}: ${PLACE[place(vv.ci, w.v)]}` : ''}  при 0/1/2/3: ${vv.by.map(x => pc(x, 0)).join(' / ')}  ответов unknown ${pc(vv.unknown, 2)}, попыток с ними ${pc(vv.unknownGames)}${vv.doubt ? `, верхняя граница V ${pc(vv.high)}` : ''}${vv.forced ? `, остановок «спасал только перенос» ${pc(vv.forced / vv.games)}` : ''}`);
      out.push({n, form: v.form, cls, slots, returns, decks: parts.map(q => q.deck), tiles: parts.map(q => q.faces.length), W: {novice: N, thoughtful: T, series: S}, V: vv});
    }
  }
  save('level-' + o.level, {...meta({label, games: GAMES, v: V}), rows: out});
}

/* ---------- MP-03: перебор раздач силуэта ---------- */
/* Отбор и проверка идут на разных метках зерна: иначе лучшая из сорока раздач выглядела бы лучше, чем она есть.
   Проверенная раздача: решение генератора разбирает поле, W обоих ботов и V целиком внутри окон вместе с 95%-м интервалом. */
const IN = (v, [a, b]) => v >= a && v <= b;
const SCAN = 'отбор', FINAL = 'проверка';
async function scan({sil, form, kinds, cls, ch, ver, slots, returns, n, goal}, ks) {
  const w = windows(cls, ch), list = ks.map(k => { const d = P.dealMap([sil, kinds, k], form, '', ver); return {k, a: [sil, kinds, k], form, d, x: facts(d)}; });
  const res = await manyW(list.flatMap(q => ['novice', 'thoughtful', 'series'].map(bot => ({parts: [q.d], slots, bot}))), GAMES, SCAN);
  list.forEach((q, i) => { [q.N, q.T, q.S] = res.slice(3 * i, 3 * i + 3); q.start = q.x.solved && (n < 8 || (q.x.free >= 6 && q.x.pairs >= 2));
    q.fit = q.start && place(q.N.ci, w.n) === 'in' && place(q.T.ci, w.t) === 'in'; });
  const good = list.filter(q => q.fit), first = await manyV(good.map(q => ({parts: [q.d], slots, returns})), 48, SCAN);
  good.forEach((q, i) => { q.V48 = first[i]; if (w.v && place(q.V48.ci, w.v) === 'out') q.fit = false; });
  return list.sort((a, b) => (b.fit - a.fit) || Math.abs(a.N.W - goal) - Math.abs(b.N.W - goal));
}
async function verify(q, {cls, ch, slots, returns}) {
  if (q.done) return q.ok;
  const w = windows(cls, ch), c = {parts: [q.d], slots};
  [q.fN, q.fT, q.fS] = await manyW(['novice', 'thoughtful', 'series'].map(bot => ({...c, bot})), GAMES, FINAL);
  const V = Math.max(400, num('v', 400, 1)); [q.V] = await manyV([{...c, returns}], V, FINAL);
  /* граница пересечена — выборка увеличивается один раз, до 1600 */
  if (w.v && place(q.V.ci, w.v) === 'edge') [q.V] = await manyV([{...c, returns}], Math.max(1600, V), FINAL);
  q.at = {n: place(q.fN.ci, w.n), t: place(q.fT.ci, w.t), v: w.v ? place(q.V.ci, w.v) : Math.abs(q.V.V - q.fN.W) <= .05 ? 'in' : 'edge'};
  q.done = true; return q.ok = Object.values(q.at).every(v => v === 'in');
}
const plain = q => q && ({key: q.d.deck, row: q.a, form: q.form, facts: q.x, scan: {novice: q.N, thoughtful: q.T, series: q.S, V48: q.V48 || null}, ...(q.done ? {final: {novice: q.fN, thoughtful: q.fT, series: q.fS, V: q.V}, place: q.at, ok: q.ok} : {})});
const brief = q => ({k: q.k, start: q.start, novice: q.N.W, thoughtful: q.T.W, series: q.S.W, V48: q.V48 ? q.V48.V : null, fit: q.fit, ...(q.done ? {place: q.at, ok: q.ok} : {})});
const lineOf = q => `${q.d.deck.padEnd(17)} W нов. ${pc(q.fN.W)} [${ci(q.fN.ci)}], вдум. ${pc(q.fT.W)} [${ci(q.fT.ci)}], серии ${pc(q.fS.W)}; V ${pc(q.V.V)} [${ci(q.V.ci)}] из ${q.V.games}, unknown ${pc(q.V.unknown, 2)}${q.V.doubt ? `, с ними V до ${pc(q.V.high)}` : ''}${q.V.forced ? `, остановок «спасал только перенос» ${pc(q.V.forced / q.V.games)}` : ''}; ${Object.values(q.at).map(v => PLACE[v]).join(', ')}`;
/* лучший набор форм: каждая прошла проверку, W вдумчивого расходится не больше чем на 10 п.п. */
async function choose(task, formsList, most = 120) {
  const all = Object.fromEntries(formsList.map(f => [f, []])), step = Math.max(40, num('deals', 40, 40, 1000)), tried = [];
  for (let from = 1; from <= Math.max(step, most); from += step) {
    for (const f of formsList) all[f].push(...await scan({...task, form: f}, Array.from({length: step}, (_, i) => from + i)));
    const [A, B] = formsList.map(f => all[f].filter(q => q.fit).sort((a, b) => Math.abs(a.N.W - task.goal) - Math.abs(b.N.W - task.goal)));
    for (const a of A.slice(0, 12)) {
      if (!await verify(a, task)) continue;
      if (!B) return {pick: [a], all, tried};
      for (const b of B.slice(0, 12)) { if (!await verify(b, task)) continue; const gap = Math.abs(a.fT.W - b.fT.W); tried.push([a.k, b.k, gap]); if (gap <= .1) return {pick: [a, b], gap, all, tried}; }
    }
  }
  return {pick: null, all, tried};
}
const silOf = s => { const i = /^\d+$/.test(s) ? +s : P.SILHOUETTES.findIndex(q => q.name.toLowerCase() === s.toLowerCase()); if (!P.SILHOUETTES[i]) die(`--sil: силуэта «${s}» нет`); return i; };
const mid = w => (w[1] >= 1 ? w[0] + .5 * (1 - w[0]) : (w[0] + w[1]) / 2);
async function find() {
  for (const k of ['sil', 'kinds', 'class', 'chapter']) if (o[k] == null) die(`--find: не хватает --${k}`);
  const sil = silOf(o.sil), kinds = num('kinds', 0, 1, P.POOL.length), copies = num('copies', 4, 2, 24), cls = num('class', 0, 0, 3), ch = num('chapter', 1, 1, 4), has = ['tall', 'base'].filter(f => P.SILHOUETTES[sil][f]), use = has.filter(f => !o.form || f === o.form);
  if (!use.length) die(`у силуэта «${name(sil)}» нет формы ${o.form}`);
  for (const f of use) { const c = P.parse(P.SILHOUETTES[sil][f]).length; if (c !== kinds * copies) die(`«${name(sil)}» ${f}: ${c} плиток, а ${kinds} узоров по ${copies} — это ${kinds * copies}`); }
  const w = windows(cls, ch), task = {sil, kinds, cls, ch, ver: num('ver', P.MAP_V, 2, 9), slots: num('slots', slotsFor(cls, ch), 1, 3), returns: num('returns', returnsFor(cls), 0, 99), n: num('number', 8, 1, 100), goal: mid(w.n)};
  const r = await choose(task, use, 40);
  for (const f of use) { const l = r.all[f]; console.log(`${name(sil)} ${f}: раздач ${l.length}, W обоих ботов в окнах ${l.filter(q => IN(q.N.W, w.n) && IN(q.T.W, w.t)).length}, вместе с интервалом ${l.filter(q => q.V48).length}, и V на 48 не вне окна ${l.filter(q => q.fit).length}`); }
  console.log(r.pick ? r.pick.map(lineOf).join('\n') + (r.gap != null ? `\nразница форм ${pc(r.gap)} п.п.` : `\nвторая форма ${has.length > 1 ? 'не запрошена' : 'отсутствует'}`) : 'подходящей раздачи нет: остаётся прежняя');
  save(`find-${sil}-${use.join('-')}-${kinds}-${cls}-${ch}`, {...meta({games: GAMES, labels: [SCAN, FINAL]}), task: {...task, name: name(sil), copies, forms: use, missing: ['tall', 'base'].filter(f => !has.includes(f)), windows: w}, pick: r.pick && r.pick.map(plain), gap: r.gap ?? null, tried: r.tried, deals: Object.fromEntries(use.map(f => [f, r.all[f].map(brief).sort((a, b) => a.k - b.k)]))});
}

/* ---------- MP-04, MP-06: кандидат карты 4 ---------- */
/* Силуэт, узоры, класс и полка — как в карте 3: размеры 68, 60, 72, 76, 72 и ритм сохранены. Меняется номер раздачи.
   goal — к какому W новичка стремиться: средние понемногу труднеют, лёгкий и трудный у середины окна */
const GOAL = {6: .77, 7: .87, 8: .74, 9: .71, 10: .55};
async function candidates() {
  const ns = range(o.candidates, 'candidates'), ver = num('ver', 4, 2, 9), rows = [];
  if (ns.some(n => n < 6 || n > 10)) die('--candidates: пилот карты 4 — только №6–10 (MP-04), остальные номера сохраняют карту 3');
  for (const n of ns) {
    const L = P.mapLevel(n, 3), [sil, kinds] = L.variants[0].list[0], cls = L.cls, ch = chapterOf(n), slots = num('slots', slotsFor(cls, ch), 1, 3), returns = num('returns', returnsFor(cls), 0, 99), w = windows(cls, ch);
    const task = {sil, kinds, cls, ch, ver, slots, returns, n, goal: GOAL[n]}, fs = L.variants.map(v => v.form);
    /* раздача карты 3 меряется так же: видно, что меняется */
    const old = [];
    for (const v of L.variants) { const d = P.dealMap(v.list[0], v.form, '', 3), q = {k: v.list[0][2], a: v.list[0], form: v.form, d, x: facts(d)}; q.N = q.T = q.S = null; await verify(q, task); old.push(q); }
    const r = await choose(task, fs), row = q => JSON.stringify([cls, +L.hard, q.map(z => [z.form, [z.a]]), ...(L.cap[0] === 2 && L.cap[1] === 3 ? [] : [L.cap])]);
    console.log(`\n№${n} ${CLASS[cls]}, ${name(sil)}, плиток ${kinds * 4}, мест ${slots}, возвратов ${returns}. Окна: новичок ${win(w.n)}, вдумчивый ${win(w.t)}, V ${win(w.v)}`);
    for (const q of old) console.log('   карта 3   ' + lineOf(q));
    if (r.pick) { for (const q of r.pick) console.log('   кандидат  ' + lineOf(q)); console.log(`   разница форм: ${r.gap == null ? 'вторая форма отсутствует' : pc(r.gap) + ' п.п.'}\n   ${row(r.pick)}`); } else { console.log('   подходящей раздачи нет: остаётся прежняя'); process.exitCode = 1; }
    rows.push({n, cls, sil, name: name(sil), tiles: kinds * 4, kinds, copies: 4, slots, returns, windows: w, goal: task.goal, forms: fs, line: r.pick ? row(r.pick) : null, gap: r.gap ?? null, oldGap: old.length > 1 ? Math.abs(old[0].fT.W - old[1].fT.W) : null,
      pick: r.pick && r.pick.map(plain), old: old.map(plain), tried: r.tried, deals: Object.fromEntries(fs.map(f => [f, r.all[f].map(brief).sort((a, b) => a.k - b.k)]))});
  }
  save('candidates-' + o.candidates, {...meta({games: GAMES, ver, labels: [SCAN, FINAL]}), rows});
}

/* ---------- сводный отчёт ---------- */
function report() {
  const load = f => { const u = new URL(`docs/wv/${f}.json`, root); return existsSync(u) ? JSON.parse(readFileSync(u, 'utf8')) : null; };
  const C = load('control'), S = load('series'), F = load('forms'), K = load('candidates-6-10'), M = ['# W и V: сверка с ТЗ 3.2 и кандидат карты 4', '', 'Собрано `node tools/wv.mjs --report` из прогонов в `docs/wv/`. Все доли в процентах, в скобках 95%-й интервал Уилсона. W — без помощи, V — с запасом возвратов класса. Это поведение программ-игроков, не прогноз для людей.', ''];
  const how = d => `Прогон: \`${d.command}\`, ${d.seconds} с, код ${d.git}, правила ${d.rules}.`;
  if (K) {
    M.push('## Кандидат карты 4: №6–10', '', how(K), '', `Силуэты, размеры, узоры, классы и полка прежние, меняются номера раздач. Отбор и проверка идут на разных зёрнах («${K.labels.join('» и «')}»), W по ${K.games} партий.`, '', '```js', ...K.rows.map(r => (r.line ? `    ${r.line},   // №${r.n}` : `    // №${r.n}: подходящей раздачи нет, остаётся строка карты 3`)), '```', '',
      `Ключи раздач начинаются с \`m${K.ver}:\`, поэтому эти строки дают измеренные раздачи только через \`dealMap(поле, форма, '', ${K.ver})\`. №1–5, №11–60 и хвост должны и в карте 4 раздаваться с приставкой \`m3:\`, иначе их раздачи сменятся.`, '',
      '| № | Класс | Форма | Раздача | Плиток | Решение, пар | W новичка | W вдумчивого | W «серии» | Побед с серией ≥3: нов. / сер. | V, 48 | V, проверка | unknown, ответов / попыток | Остановок «спасал только перенос» | Окна |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const r of K.rows) for (const [tag, l] of [['карта 3', r.old], ['**кандидат**', r.pick || []]]) for (const q of l) { const f = q.final;
      M.push(`| ${r.n} | ${CLASS[r.cls]} | ${q.form} | ${tag} \`${q.key}\` | ${q.facts.tiles} | ${q.facts.solved ? q.facts.solution : 'НЕТ'} | ${pc(f.novice.W)} (${ci(f.novice.ci)}) | ${pc(f.thoughtful.W)} (${ci(f.thoughtful.ci)}) | ${pc(f.series.W)} | ${pc(f.novice.long)} / ${pc(f.series.long)} | ${q.scan.V48 ? pc(q.scan.V48.V) : '—'} | ${pc(f.V.V)} (${ci(f.V.ci)}), ${f.V.games} | ${pc(f.V.unknown, 2)} / ${pc(f.V.unknownGames)} | ${pc(f.V.forced / f.V.games)} | нов. ${PLACE[q.place.n]}, вдум. ${PLACE[q.place.t]}, V ${PLACE[q.place.v]} |`); }
    M.push('', '| № | Мест | Возвратов | Окно W новичка | Окно W вдумчивого | Окно V | Проверено раздач | Прошли отбор | Разница форм: карта 3 → кандидат, п.п. |', '|---|---|---|---|---|---|---|---|---|');
    for (const r of K.rows) M.push(`| ${r.n} | ${r.slots} | ${r.returns} | ${win(r.windows.n)} | ${win(r.windows.t)} | ${win(r.windows.v)} | ${r.forms.map(f => `${f} ${r.deals[f].length}`).join(', ')} | ${r.forms.map(f => `${f} ${r.deals[f].filter(q => q.fit).length}`).join(', ')} | ${r.oldGap == null ? 'одна форма' : pc(r.oldGap)} → ${r.gap == null ? '—' : pc(r.gap)} |`);
    M.push('', `«Остановка» — попытка, где запас возвратов не исчерпан, но все пары гибельны и спасает только перенос на полку: бот приложения А при наличии пар его не пробует, и попытка засчитана как неудача. V поэтому слегка занижена. Все проверенные раздачи поимённо — \`docs/wv/candidates-6-10.json\`.`, '');
  }
  if (C) {
    const miss = C.cells.filter(c => Math.abs(c.d) > 5 + 1e-9);
    M.push('## Приложение Б: сверка (Q-04)', '', how(C), '', `В допуске ±5 п.п. ${C.ok} значений из ${C.total}, полностью ${C.okRows} строк из ${C.rows}. Среднее отклонение по модулю ${C.mean.toFixed(2)} п.п., со знаком ${C.bias.toFixed(2)} п.п.`, '');
    if (miss.length) M.push('| № | Бот | Мест | Раздача | Зерно партии 1 | W | ТЗ | Разница | W на 10-кратной выборке | Разница |', '|---|---|---|---|---|---|---|---|---|---|', ...miss.map(c => `| ${c.n} | ${BOT_RU[c.bot]} | ${c.slots} | ${c.decks.map(d => `\`${d}\``).join(' + ')} | ${c.seed1.join(' + ')} | ${pc(c.W)} | ${c.ref} | ${c.d.toFixed(1)} | ${pc(c.W10)} | ${c.d10.toFixed(1)} |`), '');
  }
  if (S) M.push('## Приложение Ж.1: стратегия серий', '', how(S), '', '| № | Раздача | Победы А (ТЗ) | Победы Б (ТЗ) | С серией ≥3, А (ТЗ) | С серией ≥3, Б (ТЗ) |', '|---|---|---|---|---|---|', ...S.rows.map(r => `| ${r.n} | \`${r.deck}\` | ${r.now.map((v, i) => `${v.toFixed(i < 2 ? 2 : 1).replace('.', ',')} (${String(r.ref[i]).replace('.', ',')})`).join(' | ')} |`), '');
  if (F) { const two = F.rows.filter(r => r.gap != null), bad = two.filter(r => r.gap > .1);
    M.push('## Разница форм на карте 3 (MP-05)', '', how(F), '', `Пар форм ${two.length}, расхождение W вдумчивого больше 10 п.п. у ${bad.length}: ${bad.map(r => '№' + r.n).join(', ') || 'нет'}. Одна форма у ${F.rows.length - two.length} номеров.`, '', '| № | Мест | tall | base | Разница, п.п. |', '|---|---|---|---|---|', ...F.rows.map(r => `| ${r.n} | ${r.slots} | ${r.tall ? pc(r.tall.W) : 'отсутствует'} | ${r.base ? pc(r.base.W) : 'отсутствует'} | ${r.gap == null ? '—' : pc(r.gap) + (r.gap > .1 ? ' ⚠' : '')} |`), ''); }
  const rest = existsSync(new URL('docs/wv/', root)) ? readdirSync(new URL('docs/wv/', root)).filter(f => /^(find|level)-.*json$/.test(f)) : [];
  if (rest.length) M.push('## Другие прогоны', '', ...rest.map(f => `- \`docs/wv/${f}\``), '');
  if (o.dry) console.log(M.join('\n')); else { writeFileSync(new URL('docs/wv-report.md', root), M.join('\n')); console.log('записано docs/wv-report.md'); }
}

const runOne = o.help ? null : o.control ? control : o.series ? series : o.forms ? forms : o.level ? level : o.find ? find : o.candidates ? candidates : o.report ? report : null;
if (!runOne) { console.log(HELP); if (!o.help) process.exitCode = process.argv.length > 2 ? 2 : 0; }
else { try { await runOne(); } finally { if (team) await team.stop(); } }
