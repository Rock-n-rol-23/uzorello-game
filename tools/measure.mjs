/* Мерка сложности D (ТЗ 3.0, A-01…A-03, приложение А). Работает при сборке карты, в игру не входит.
   Бот-новичок берёт случайную доступную пару, без пар кладёт на полку случайную свободную плитку. После каждого хода положение
   оценивает решатель игры (3000 положений). Вердикт «тупик» — это карточка тупика у игрока: ход отменяется, тупик записан.
   D      доля партий, где карточка появилась хотя бы раз
   dead   сколько карточек в среднем на партию
   G0     доля побед осмотрительного бота без полки (tools/rate.mjs)
   Поля одного расклада играются подряд: тупики партии складываются, поэтому measure отдаёт список по партиям.
   Из командной строки: node tools/measure.mjs 1 60 [партий]   — таблица по карте игры
                        node tools/measure.mjs --control        — сверка с контрольными строками ТЗ (docs/tz/control-7ff95e2.json) */
import {Worker, isMainThread, parentPort} from 'node:worker_threads';
import {readFileSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {PURE as P} from '../tests/pure.mjs';
import {rate} from './rate.mjs';

export const NODES = 3000, GAMES = 48;

/* одна партия: сколько раз игра показала бы карточку тупика */
export function play(tiles, form, g, cap = 2, nodes = NODES) {
  const r = P.rng(g);
  let s = P.start({form, tiles}, cap), dead = 0;
  while (!P.cleared(s)) {
    let m = P.pairs(s);
    if (!m.length) {
      if (s.shelf.length >= s.cap) break;
      m = []; for (let i = 0; i < s.tiles.length; i++) if (P.free(s.tiles, s.gone, i)) m.push([i, -1]);
    }
    for (let i = m.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [m[i], m[j]] = [m[j], m[i]]; }
    let ok = false;
    for (const [a, b] of m) {
      const n = {...(b < 0 ? P.shelve(s, a) : P.pair(s, a, b)), prev: null};
      if (!P.cleared(n) && P.solve(n, nodes).status === 'dead') { dead++; continue; }
      s = n; ok = true; break;
    }
    if (!ok) break;
  }
  return dead;
}
/* поле целиком: число тупиков в каждой партии */
export const measure = (q, {games = GAMES, cap = 2, from = 1} = {}) => { const t = P.startPart(q).tiles; return Array.from({length: games}, (_, i) => play(t, q.form, from + i, cap)); };
/* итог расклада из нескольких полей */
export const sum = lists => { const a = lists[0].map((_, i) => lists.reduce((s, l) => s + l[i], 0)); return {D: a.filter(Boolean).length / a.length, dead: a.reduce((s, v) => s + v, 0) / a.length}; };

/* очередь заданий на потоках: jobs — [{q, opt}], ответ — списки measure (или {m, g0}, если opt.g0) */
export function crew(N = 10) {
  const pool = Array.from({length: N}, () => new Worker(fileURLToPath(import.meta.url), {workerData: {crew: true}}));
  const run = jobs => new Promise((res, rej) => {
    const out = new Array(jobs.length); let next = 0, left = jobs.length;
    if (!left) return res(out);
    for (const w of pool) {
      w.removeAllListeners('message'); w.removeAllListeners('error'); w.on('error', rej);
      const feed = () => { if (next < jobs.length) { w.postMessage({...jobs[next], id: next}); next++; } };
      w.on('message', m => { out[m.id] = m.v; if (!--left) return res(out); feed(); });
      feed();
    }
  });
  return {run, stop: () => pool.forEach(w => w.terminate())};
}
const work = ({q, opt = {}}) => {
  const m = measure(q, opt);
  return opt.g0 ? {m, g0: rate(P.startPart(q).tiles, q.faces, null, {games: 0, careful: opt.g0, seed: P.hashStr('rate:' + q.deck)}).g0} : m;
};

if (!isMainThread) parentPort.on('message', j => parentPort.postMessage({id: j.id, v: work(j)}));
else if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const c = crew(), pc = v => String(Math.round(100 * v)).padStart(4) + '%', t0 = Date.now();
  const control = process.argv.includes('--control') ? JSON.parse(readFileSync(new URL('../docs/tz/control-7ff95e2.json', import.meta.url), 'utf8')) : null;
  /* контрольные строки сняты со сборки 7ff95e2: они сверяются с картой версии 2 */
  const ver = control ? 2 : P.MAP_V, [from = 1, to = 60, games = GAMES] = process.argv.slice(2).filter(a => /^\d+$/.test(a)).map(Number), rows = [];
  for (let n = from; n <= to; n++) for (const v of P.mapLevel(n, ver).variants) rows.push({n, form: v.form, cap: P.mapLevel(n, ver).cap[0], parts: P.dealParts(n, v.form, {ver})});
  const res = await c.run(rows.flatMap(r => r.parts.map(q => ({q, opt: {games, g0: 200, cap: r.cap}})))); c.stop();
  let i = 0, ok = 0, all = 0;
  for (const r of rows) {
    const list = r.parts.map(() => res[i++]), x = sum(list.map(l => l.m)), ref = control && control[r.n] && control[r.n][r.form];
    if (ref != null) { all++; if (Math.abs(100 * x.D - ref) <= 20) ok++; }
    console.log(`№${String(r.n).padEnd(3)} ${r.form.padEnd(5)} плиток ${String(r.parts.reduce((a, q) => a + q.faces.length, 0)).padStart(3)}  D ${pc(x.D)}  тупиков ${x.dead.toFixed(1).padStart(5)}  G0 ${list.map(l => pc(l.g0)).join(' +')}${ref != null ? `   ТЗ ${ref}%  ${Math.abs(100 * x.D - ref) <= 20 ? '' : '← мимо'}` : ''}`);
  }
  if (control) console.log(`сходится ${ok} из ${all} (${(100 * ok / all).toFixed(0)}%), нужно не меньше 80%`);
  console.log(`всего ${((Date.now() - t0) / 1000).toFixed(1)} с`);
}
