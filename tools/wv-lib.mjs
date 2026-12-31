/* W и V раздачи (ТЗ 3.2, §5, приложение А). Работает при подборе карты, в игру не входит. Командная строка — tools/wv.mjs.
   W   доля партий, где бот очистил поле и полку без возвратов, подсказок и перемешиваний
   V   доля партий новичка, где решатель (3000 положений на ход) отклонил не больше ходов, чем запас возвратов
   Правила берутся из PURE: соседи плиток выведены из PURE.blockers, семьи — PURE.FAMILY, решатель — PURE.solve.
   Для скорости партия W считает свободные плитки счётчиками; tests/wv.test.mjs сверяет её ход за ходом с партией на состояниях PURE. */
import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads';
import {availableParallelism} from 'node:os';
import {fileURLToPath} from 'node:url';
import {PURE as P} from '../tests/pure.mjs';

export const NODES = 3000, BOTS = ['novice', 'thoughtful', 'series'];
export const BOT_RU = {novice: 'новичок', thoughtful: 'вдумчивый', series: 'серии'};

/* зерно партии: метка прогона, раздача, места, бот, номер партии. Для V вместо бота стоит «V» */
export const seedOf = (label, deck, slots, bot, g) => P.hashStr(['wv', label, deck, slots, bot, g].join(':'));

/* ---------- статистика ---------- */
/* 95%-й интервал Уилсона */
export function wilson(ok, n, z = 1.959963984540054) {
  if (!n) return [0, 1];
  const p = ok / n, q = z * z / n, mid = (p + q / 2) / (1 + q), half = z * Math.sqrt(p * (1 - p) / n + q / (4 * n)) / (1 + q);
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}
/* место оценки относительно окна: in — весь интервал внутри, out — весь снаружи, edge — пересекает границу («пограничный»).
   Граница 0 или 100% пересечена быть не может */
export function place([lo, hi], [a, b]) {
  if (hi < a || lo > b) return 'out';
  return (a <= 0 || lo >= a) && (b >= 1 || hi <= b) ? 'in' : 'edge';
}

/* ---------- партия W ---------- */
const BOARDS = new WeakMap();
/* соседи плитки: up — кто лежит сверху, lf и rt — кто закрывает края; dn — на ком лежит сама. Всё из PURE.blockers */
export function board(tiles) {
  if (BOARDS.has(tiles)) return BOARDS.get(tiles);
  const n = tiles.length, none = new Array(n).fill(false), up = [], lf = [], rt = [], dn = tiles.map(() => []);
  for (let i = 0; i < n; i++) {
    const first = P.blockers(tiles, none, i), top = first.filter(j => tiles[j].z > tiles[i].z), gone = none.slice();
    for (const j of top) gone[j] = true;
    const side = top.length ? P.blockers(tiles, gone, i) : first;
    up.push(top); lf.push(side.filter(j => tiles[j].x < tiles[i].x)); rt.push(side.filter(j => tiles[j].x > tiles[i].x));
    for (const j of top) dn[j].push(i);
  }
  /* near[i] — чья свобода меняется, когда плитку i сняли */
  const b = {n, up, lf, rt, dn, near: tiles.map((_, i) => [...new Set([...dn[i], ...lf[i], ...rt[i]])])};
  BOARDS.set(tiles, b); return b;
}
const pick = (r, list) => list[Math.floor(r() * list.length)];
const best = (r, list, f) => { let top = -Infinity, same = []; for (const q of list) { const v = f(q); if (v > top) { top = v; same = [q]; } else if (v === top) same.push(q); } return pick(r, same); };

/* одна партия без возвратов. Ответ: { win, most — самая длинная серия, moves — если просили log } */
export function playW(tiles, slots, bot, seed, log = false) {
  const b = board(tiles), {n, up, lf, rt, dn, near} = b, face = tiles.map(t => t.face), r = P.rng(seed);
  const cu = up.map(l => l.length), cl = lf.map(l => l.length), cr = rt.map(l => l.length), gone = new Uint8Array(n), moves = log ? [] : null;
  let shelf = [], left = n, fam = null, run = 0, most = 0;
  const step = (i, d) => { gone[i] = d < 0 ? 1 : 0; for (const j of dn[i]) cu[j] += d; for (const j of lf[i]) cr[j] += d; for (const j of rt[i]) cl[j] += d; };
  const free = i => !gone[i] && !cu[i] && (!cl[i] || !cr[i]);
  const onShelf = i => shelf.includes(i);
  /* насколько больше свободных плиток станет в выкладке, если снять эти (плитки полки свободных не меняют) */
  const gain = ids => {
    const at = ids.filter(i => !onShelf(i)), look = [...new Set(at.flatMap(i => near[i]))].filter(j => !at.includes(j));
    let g = -at.length;
    for (const j of look) if (free(j)) g--;
    for (const i of at) step(i, -1);
    for (const j of look) if (free(j)) g++;
    for (const i of at) step(i, 1);
    return g;
  };
  /* после переноса t сразу есть пара: пар до него не было, значит её может дать только открывшаяся плитка */
  const givesPair = t => {
    const was = new Set(near[t].filter(free)); step(t, -1);
    const open = [...shelf, t]; for (let i = 0; i < n; i++) if (free(i)) open.push(i);
    const yes = near[t].some(j => !was.has(j) && free(j) && open.some(i => i !== j && face[i] === face[j]));
    step(t, 1); return yes;
  };
  for (;;) {
    if (!left && !shelf.length) return {win: true, most, moves};
    const F = [], O = [], pairs = [];
    for (let i = 0; i < n; i++) { const f = free(i); if (f) F.push(i); if (f || (shelf.length && onShelf(i))) O.push(i); }
    for (let i = 0; i < O.length; i++) for (let j = i + 1; j < O.length; j++) if (face[O[i]] === face[O[j]]) pairs.push([O[i], O[j]]);
    if (pairs.length) {
      let p;
      if (bot === 'thoughtful') p = best(r, pairs, gain);
      else { const same = bot === 'series' && fam != null ? pairs.filter(q => P.FAMILY[face[q[0]]] === fam) : []; p = pick(r, same.length ? same : pairs); }
      for (const i of p) if (onShelf(i)) shelf = shelf.filter(q => q !== i); else { step(i, -1); left--; }
      const f = P.FAMILY[face[p[0]]]; run = f === fam ? run + 1 : 1; fam = f; most = Math.max(most, run);
      if (log) moves.push({t: 'pair', a: p[0], b: p[1]});
      continue;
    }
    if (shelf.length >= slots || !F.length) return {win: false, most, moves};
    const t = bot === 'thoughtful' ? best(r, F, i => 1000 * givesPair(i) + gain([i])) : pick(r, F);
    step(t, -1); left--; shelf.push(t); fam = null; run = 0;
    if (log) moves.push({t: 'shelf', a: t});
  }
}
/* пачка партий: { games, wins, long — побед с серией от трёх пар, run — сумма самых длинных серий в победах } */
export function runW({tiles, deck, slots, bot, label = '', from = 1, games = 1000, seeds = null}) {
  let wins = 0, long = 0, run = 0;
  for (let g = from; g < from + games; g++) {
    const q = playW(tiles, slots, bot, seeds == null ? seedOf(label, deck, slots, bot, g) : seeds + g);
    if (q.win) { wins++; run += q.most; if (q.most >= 3) long++; }
  }
  return {games, wins, long, run};
}

/* ---------- попытка V ---------- */
/* Одно поле. dead — отклонённых решателем ходов, unknown — ответов без вердикта, asked — всех вопросов решателю.
   stuck — ходов не осталось, dead при этом бесконечность, как в приложении А. Так бывает в двух случаях: после хода с ответом unknown
   либо когда спасает только перенос на полку, а бот приложения А при наличии пар переносов не пробует (forced в levelV). */
export function playV(tiles, slots, seed, {nodes = NODES, solve = P.solve} = {}) {
  const r = P.rng(seed); let s = P.start({form: '', tiles}, slots), dead = 0, unknown = 0, asked = 0;
  while (!P.cleared(s)) {
    let m = P.pairs(s);
    if (!m.length && s.shelf.length < s.cap) for (let i = 0; i < tiles.length; i++) if (P.free(s.tiles, s.gone, i)) m.push([i, -1]);
    for (let i = m.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [m[i], m[j]] = [m[j], m[i]]; }
    let moved = false;
    for (const [a, b] of m) {
      const n = {...(b < 0 ? P.shelve(s, a) : P.pair(s, a, b)), prev: null};
      if (!P.cleared(n)) {
        const {status} = solve(n, nodes); asked++;
        if (status === 'dead') { dead++; continue; }
        if (status === 'unknown') unknown++;
      }
      s = n; moved = true; break;
    }
    if (!moved) return {dead: Infinity, seen: dead, unknown, asked, stuck: true};
  }
  return {dead, seen: dead, unknown, asked, stuck: false};
}
export const runV = ({tiles, deck, slots, label = '', from = 1, games = 48, nodes = NODES}) =>
  Array.from({length: games}, (_, i) => playV(tiles, slots, seedOf(label, deck, slots, 'V', from + i), {nodes}));

/* итог W расклада: произведение по полям; интервал — дельта-метод для логарифма (для одного поля — Уилсон) */
export function levelW(parts) {
  const w = parts.map(p => p.wins / p.games), W = w.reduce((a, v) => a * v, 1);
  const ci = parts.length === 1 ? wilson(parts[0].wins, parts[0].games) : (() => {
    if (!W) return [0, Math.min(...parts.map(p => wilson(p.wins, p.games)[1]))];
    const se = Math.sqrt(parts.reduce((a, p, i) => a + (1 - Math.min(w[i], 1 - .5 / p.games)) / (Math.min(w[i], 1 - .5 / p.games) * p.games), 0));
    return [W * Math.exp(-1.96 * se), Math.min(1, W * Math.exp(1.96 * se))];
  })();
  /* серия от трёх пар хотя бы на одном поле среди побед */
  const long = 1 - parts.reduce((a, p) => a * (p.wins ? 1 - p.long / p.wins : 1), 1);
  return {W, ci, long, games: parts[0].games, parts: w};
}
/* итог V расклада: гибельные ходы одной попытки складываются по полям */
export function levelV(parts, returns) {
  const n = parts[0].length, tries = Array.from({length: n}, (_, g) => parts.map(p => p[g])), sum = (t, k) => t.reduce((a, q) => a + q[k], 0);
  const ok = tries.filter(t => sum(t, 'dead') <= returns).length, asked = tries.reduce((a, t) => a + sum(t, 'asked'), 0), unknown = tries.reduce((a, t) => a + sum(t, 'unknown'), 0);
  /* попытки, которые остановились после ответа unknown, не исчерпав запас: верхняя граница V считает их успешными.
     forced — то же без единого unknown: ограничение самого бота, а не решателя, поэтому в границу не входит */
  const halt = tries.filter(t => t.some(q => q.stuck) && sum(t, 'seen') <= returns), doubt = halt.filter(t => t.some(q => q.stuck && q.unknown)).length, forced = halt.length - doubt;
  return {V: ok / n, ok, games: n, ci: wilson(ok, n), high: (ok + doubt) / n, doubt, forced, returns, unknown: asked ? unknown / asked : 0, unknownGames: tries.filter(t => sum(t, 'unknown')).length / n,
    dead: tries.reduce((a, t) => a + sum(t, 'seen'), 0) / n, by: [0, 1, 2, 3].map(k => tries.filter(t => sum(t, 'dead') <= k).length / n)};
}

/* ---------- потоки ---------- */
const work = j => (j.kind === 'V' ? runV(j) : runW(j));
export function crew(N = Math.max(1, availableParallelism() - 2)) {
  const pool = Array.from({length: N}, () => new Worker(fileURLToPath(import.meta.url), {workerData: {wv: true}}));
  const raw = jobs => new Promise((res, rej) => {
    const out = new Array(jobs.length); let next = 0, left = jobs.length;
    if (!left) return res(out);
    for (const w of pool) {
      w.removeAllListeners('message'); w.removeAllListeners('error'); w.on('error', rej);
      const feed = () => { if (next < jobs.length) { w.postMessage({id: next, j: jobs[next]}); next++; } };
      w.on('message', m => { out[m.id] = m.v; if (!--left) return res(out); feed(); });
      feed();
    }
  });
  /* длинное задание режется на куски; номера партий сохраняются, поэтому итог не зависит от числа потоков */
  const run = async jobs => {
    const cuts = jobs.map(j => { const bit = j.kind === 'V' ? 10 : 250, a = []; for (let g = 0; g < j.games; g += bit) a.push({...j, from: (j.from ?? 1) + g, games: Math.min(bit, j.games - g)}); return a; });
    const out = await raw(cuts.flat()); let i = 0;
    return cuts.map((a, k) => { const l = out.slice(i, i += a.length); return jobs[k].kind === 'V' ? l.flat() : l.reduce((x, y) => ({games: x.games + y.games, wins: x.wins + y.wins, long: x.long + y.long, run: x.run + y.run})); });
  };
  return {run, size: N, stop: () => Promise.all(pool.map(w => w.terminate()))};
}
if (!isMainThread && workerData && workerData.wv) parentPort.on('message', ({id, j}) => parentPort.postMessage({id, v: work(j)}));
