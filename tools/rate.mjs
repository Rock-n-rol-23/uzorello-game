/* Оценка раздач: насколько поле прощает игру без плана. Работает при сборке карты, в игру не входит.
   Модуль: rate(pos, faces, solution, {games, seed}) → {r2, g0, free, pairs, late, dry}.
   Из командной строки: node tools/rate.mjs            — уровни №1–7 (обе версии №4) и сверка с правилами игры
                        node tools/rate.mjs 8 60       — уровни карты с 8 по 60, каждое поле в каждой форме
   r2    доля побед бота, который снимает случайную доступную пару, а без пар кладёт случайную свободную плитку на полку из двух мест
   g0    доля побед бота, который снимает пару, открывающую больше всего плиток; полки у него нет
   free, pairs  свободных плиток и доступных пар в начале
   late  доля партий r2, где первый тупик случился, когда на поле осталась четверть плиток или меньше
   dry   записанное решение разбирает поле без полки */
import {pathToFileURL} from 'node:url';
import {PURE as P} from '../tests/pure.mjs';

/* соседи каждой плитки: кто лежит сверху, кто слева и справа; считаются один раз на силуэт */
const BOARDS = new WeakMap();
export function board(pos) {
  if (BOARDS.has(pos)) return BOARDS.get(pos);
  const n = pos.length, up = [], lf = [], rt = [], dn = pos.map(() => []);
  for (let i = 0; i < n; i++) {
    const near = f => pos.map((_, j) => j).filter(j => f(pos[j], pos[i]));
    up.push(near((a, t) => a.z === t.z + 1 && Math.abs(a.x - t.x) < 2 && Math.abs(a.y - t.y) < 2));
    lf.push(near((a, t) => a.z === t.z && a.x === t.x - 2 && Math.abs(a.y - t.y) < 2));
    rt.push(near((a, t) => a.z === t.z && a.x === t.x + 2 && Math.abs(a.y - t.y) < 2));
    for (const j of up[i]) dn[j].push(i);
  }
  const b = {n, up, lf, rt, dn}; BOARDS.set(pos, b); return b;
}

/* поле в работе: счётчики соседей вместо обхода всех плиток */
function table(b) {
  const {n, up, lf, rt, dn} = b, cu = new Int8Array(n), cl = new Int8Array(n), cr = new Int8Array(n), gone = new Uint8Array(n);
  const reset = () => { gone.fill(0); for (let i = 0; i < n; i++) { cu[i] = up[i].length; cl[i] = lf[i].length; cr[i] = rt[i].length; } };
  const take = i => { gone[i] = 1; for (const j of dn[i]) cu[j]--; for (const j of lf[i]) cr[j]--; for (const j of rt[i]) cl[j]--; };
  const back = i => { gone[i] = 0; for (const j of dn[i]) cu[j]++; for (const j of lf[i]) cr[j]++; for (const j of rt[i]) cl[j]++; };
  const free = i => !gone[i] && !cu[i] && (!cl[i] || !cr[i]);
  return {n, dn, lf, rt, gone, reset, take, back, free};
}

/* одна партия бота r2: { win, left } — сколько плиток было на поле при первом тупике (0 — тупика не было) */
function wander(t, faces, r) {
  t.reset();
  const F = new Int16Array(t.n), P2 = new Int32Array(4096), shelf = [];
  let left = t.n, dead = 0;
  for (;;) {
    if (!left && !shelf.length) return {win: true, left: dead};
    let m = 0, k = 0;
    for (let i = 0; i < t.n; i++) if (t.free(i)) F[m++] = i;
    for (let i = 0; i < m; i++) {
      for (let j = i + 1; j < m; j++) if (faces[F[i]] === faces[F[j]]) P2[k++] = F[i] * 1024 + F[j];
      for (const s of shelf) if (faces[s] === faces[F[i]]) P2[k++] = F[i] * 1024 + s;
    }
    if (k) {
      const q = P2[Math.floor(r() * k)];
      for (const i of [q >> 10, q & 1023]) { const s = shelf.indexOf(i); if (s >= 0) shelf.splice(s, 1); else { t.take(i); left--; } }
      continue;
    }
    if (shelf.length >= 2 || !m) return {win: false, left: left + shelf.length};
    const a = F[Math.floor(r() * m)];
    t.take(a); left--; shelf.push(a);
  }
}

/* одна партия осмотрительного бота без полки */
function careful(t, faces, r) {
  t.reset();
  const F = new Int16Array(t.n);
  let left = t.n;
  while (left) {
    let m = 0, best = -1, pick = null, same = 0;
    for (let i = 0; i < t.n; i++) if (t.free(i)) F[m++] = i;
    for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) if (faces[F[i]] === faces[F[j]]) {
      const a = F[i], b = F[j], near = new Set([...t.dn[a], ...t.lf[a], ...t.rt[a], ...t.dn[b], ...t.lf[b], ...t.rt[b]]);
      let was = 0, now = 0;
      for (const q of near) if (q !== a && q !== b && t.free(q)) was++;
      t.take(a); t.take(b);
      for (const q of near) if (t.free(q)) now++;
      t.back(b); t.back(a);
      const g = now - was;
      if (g > best) { best = g; same = 1; pick = [a, b]; } else if (g === best && r() * ++same < 1) pick = [a, b];
    }
    if (!pick) return false;
    t.take(pick[0]); t.take(pick[1]); left -= 2;
  }
  return true;
}

export function rate(pos, faces, solution, {games = 500, careful: gc = games, seed = 1} = {}) {
  const t = table(board(pos)), r = P.rng(seed);
  let win = 0, late = 0, g0 = 0;
  for (let i = 0; i < games; i++) { const q = wander(t, faces, r); if (q.win) win++; else if (q.left <= pos.length / 4) late++; }
  for (let i = 0; i < gc; i++) if (careful(t, faces, r)) g0++;
  t.reset();
  const F = []; for (let i = 0; i < t.n; i++) if (t.free(i)) F.push(i);
  let pairs = 0; for (let i = 0; i < F.length; i++) for (let j = i + 1; j < F.length; j++) if (faces[F[i]] === faces[F[j]]) pairs++;
  let dry = !!solution; for (const [a, b] of solution || []) { if (!t.free(a) || !t.free(b) || faces[a] !== faces[b]) { dry = false; break; } t.take(a); t.take(b); }
  return {r2: win / games, g0: gc ? g0 / gc : null, free: F.length, pairs, late: late / games, dry: dry && t.gone.every(Boolean)};
}
/* быстрый отсев: только доля побед бота r2 */
export function quick(pos, faces, games, seed = 1) { const t = table(board(pos)), r = P.rng(seed); let w = 0; for (let i = 0; i < games; i++) if (wander(t, faces, r).win) w++; return w / games; }
export const cls = r2 => (r2 >= .85 ? 0 : r2 >= .6 ? 1 : r2 >= .3 ? 2 : 3);
export const CLASS = ['лёгкий', 'средний', 'трудный', 'испытание'];

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [from = 1, to = 7] = process.argv.slice(2).map(Number), pc = v => (100 * v).toFixed(1).padStart(5) + '%';
  console.log('уровень  форма поле  силуэт        плиток узоров    R2      G0   своб. пар  поздн.  решён  класс');
  for (let n = from; n <= to; n++) for (const v of P.mapLevel(n).variants) for (const pilot of n === 4 ? [false, true] : [false])
    P.dealParts(n, v.form, {pilot}).forEach((q, i) => {
      const s = P.startPart(q), pos = s.tiles, d = P.mapLevel(n).old ? P.dealMain(n, v.form, pilot) : P.dealMap(v.list[i], v.form);
      const x = rate(pos, q.faces, d.solution, {seed: P.hashStr('rate:' + q.deck)});
      if (x.pairs !== P.pairs(s).length) throw new Error('пары на старте не совпали с правилами игры');
      console.log(`${String(n).padStart(4)}${pilot ? 'Б' : ' '}    ${v.form.padEnd(5)} ${i + 1}/${v.parts}  ${P.SILHOUETTES[q.sil].name.padEnd(13)} ${String(pos.length).padStart(4)}  ${String(new Set(q.faces).size).padStart(4)}   ${pc(x.r2)}  ${pc(x.g0)}  ${String(x.free).padStart(3)} ${String(x.pairs).padStart(4)}   ${pc(x.late)}  ${x.dry ? 'да ' : 'НЕТ'}  ${CLASS[cls(x.r2)]}`);
    });
}
