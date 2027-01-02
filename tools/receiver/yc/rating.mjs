/* Рейтинг «Узорелло» (ТЗ 3.2, §7–8: SV-03, SV-04, TM-01, TM-03, TM-04, TM-06, ST-06). Вся логика без облака и без зависимостей.
   Правила игры сервер берёт из копий блока PURE (tools/receiver/build-pure.mjs): журнал партии проигрывается теми же функциями, что в игре.
   Хранилище то же, что у приёмника событий (ydb.mjs в облаке, memory.mjs в тестах). Кроме store.transaction (запись, целиком или никак)
   есть store.read(fn, {signal}) — снимок только для чтения: в нём идут все подсчёты таблицы, записи с ним не спорят. Методы:
     запись и чтение по ключу (transaction): decision(u, attempt) → строка JSON | null;  setDecision(u, attempt, json, at)
       attempts(d, u) → [{attempt, t0, state, deal, build}];  setAttempt({d, u, attempt, t0, state, deal, build}, at)
       day(d, u) → {alias, time, score} | null;  addDay({d, u, alias, time, score, rk, slot, attempt}, at) — строка и +1 в счётчике её отрезка времени
       dayLog(d, h) → u | null;  setDayLog(d, h, u, at) — чей журнал с таким отпечатком уже зачтён за дату
       level(k, u) → {time, score} | null;  setLevel({k, u, time, score}, at, {add, drop}) — строка; add и drop — отрезки, чьи счётчики растут и убывают
     подсчёты (read): day, level;  daySlots(d), levelSlots(k) → [[отрезок, число строк]] по возрастанию — их сумма и есть число участников
       dayTop(d, n) → [{u, alias, time, score}] по rk;  dayBefore(d, lo, rk, hi) → среди строк с lo ≤ ключ < hi: {ahead: с ключом меньше rk, le: всех}
       dayTimes(d, lo, from, n) → времена строк с ключом от lo, по возрастанию, пропустив from;  levelRange(k, lo, t) — строк с lo ≤ время ≤ t
       levelTimes(k, lo, from, n)
   rk — ключ порядка таблицы дня: время, затем больший счёт (rkOf). Равный ключ — общее место.
   Отрезки времени (slotOf) идут с шагом 2 %: место игрока — сумма счётчиков более быстрых отрезков плюс счёт строк своего отрезка,
   поэтому ни один запрос не читает все строки даты.
   Маршруты: start и result — POST, board и norm — GET. Отказ по существу — ответ 200 с ok: true и status или с ok: false и reason;
   400 — запрос чужого вида; 429 и 503 — как у приёмника событий. */
import {randomUUID, createHash} from 'node:crypto';
import {LIMITS, limit} from './core.mjs';

export const RATE = {
  others: 30,             /* TM-01, TM-06: сравнение и таблица видны, когда других игроков с результатом не меньше */
  norm: 100,              /* ST-06: справочная медиана — от стольких результатов */
  top: 20,                /* строк в таблице дня */
  minPair: 500,           /* SV-04: быстрее 0,5 с на пару не бывает */
  net: 10000,             /* на сколько часы игры могут обогнать время сервера между стартом и финишем: дорога запросов. В зачёт идёт время сервера, поэтому допуск щедрый */
  delay: 15000,           /* заказ: результат дошёл до сервера позже, чем на столько мс после победы по часам игры (поле wall), — не в зачёт, только личный рекорд */
  grace: 2 * 3600e3,      /* заказ, начатый в свою дату, можно закончить в зачёт до 02:00 UTC следующего дня */
  log: 6000,              /* действий в журнале */
  mixes: 60,              /* перемешиваний в журнале */
  budget: 1500,           /* мс на проигрывание одного журнала */
  tries: 50,              /* зачётных стартов на игрока за дату */
  deal: 200,              /* длина имени раздачи */
  tail: 10000,            /* журнал и итог: между последним действием и временем партии не больше стольких мс */
  levels: 1000,           /* номера кампании, по которым ведётся сравнение; дальше — только личный рекорд */
  keep: 5000,             /* строк на один расклад кампании: новые игроки сверх предела сравниваются, но не сохраняются */
  cache: 30000,           /* столько мс экземпляр функции помнит верх таблицы дня, счётчик и медиану */
};
/* ключ порядка таблицы дня: меньшее время, затем больший счёт. Счёт не больше 10^7, время не больше 26 часов — число точное */
const RK = 10000001;
/* отрезки времени: 0–1 с, дальше каждый на 2 % шире — до 28 часов их меньше 600. Границы — целые числа, одни и те же в любой версии Node */
export const EDGE = [0, 1000];
while (EDGE.at(-1) < 1e8) EDGE.push(EDGE.at(-1) + Math.floor(EDGE.at(-1) / 50));
export const slotOf = time => { let a = 0, b = EDGE.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (EDGE[m] <= time) a = m; else b = m - 1; } return a; };
export const rkOf = (time, score) => time * RK + (RK - 1 - Math.min(RK - 1, Math.max(0, score)));
/* отпечаток журнала: одинаковая до миллисекунды партия у другого игрока — копия */
const digest = (d, log) => createHash('sha256').update(d + '|' + log.map(a => a.join(',')).join(';')).digest('hex').slice(0, 40);
const ID = /^[\w.:-]{1,64}$/, DAY = /^\d{4}-\d\d-\d\d$/, PV = /^[a-z0-9]{1,40}$/, DAY_MS = 864e5;
const isDay = d => typeof d === 'string' && DAY.test(d) && (new Date(d + 'T00:00:00Z').toJSON() || '').slice(0, 10) === d;
const utcDay = t => new Date(t).toJSON().slice(0, 10);
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const hash = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; };

/* заказ даты по правилам версии: считается один раз на экземпляр функции */
const orders = new WeakMap();
function orderOf(P, d) {
  let m = orders.get(P);
  if (!m) orders.set(P, m = new Map());
  if (!m.has(d)) { if (m.size > 16) m.clear(); let o = null; try { o = P.orderDeal(d); } catch (e) { o = null; } m.set(d, o); }
  return m.get(d);
}
/* имя игрока (TM-07): тройка номеров или сам текст на одном из языков игры → 'a.n.k'; всё остальное — пусто, в таблице будет «Игрок N» */
export function aliasOf(P, v) {
  let q = Array.isArray(v) ? P.readName(v) : null;
  if (!q && typeof v === 'string' && v.length <= 60) {
    for (const L of Object.values(P.NAMES)) for (let a = 0; a < L.a.length && !q; a++) for (let n = 0; n < L.n.length && !q; n++) {
      const head = L.a[a] + ' ' + L.n[n] + ' ';
      if (v.startsWith(head) && /^[1-9]\d?$/.test(v.slice(head.length))) q = P.readName([a, n, +v.slice(head.length)]);
    }
  }
  return q ? q.join('.') : '';
}
const aliasOut = s => (s ? s.split('.').map(Number) : null);

/* Проверка результата по журналу (SV-04). q — тело запроса после разбора. Журнал — действия по порядку, каждое [вид, мс игры, …]:
     ['p', мс, a, b] снять пару;  ['s', мс, a] отложить на полку;  ['u', мс, k] возврат на k ходов (одна «Отмена» — k = 1);
     ['h', мс] подсказка;  ['f', мс] перемешивание;  ['c', мс] третье место;  ['n', мс] следующее поле;  ['z', мс] второе или третье поле заново.
   Раздача строится здесь по дате или номеру; из запроса берётся только её имя — для сверки. Итог: {pairs, base, sc} или {reason, note}. */
export function verify(P, q, {budget = RATE.budget, clock = () => performance.now()} = {}) {
  const bad = (reason, note = '') => ({reason, note}), daily = q.mode === 'daily', began = clock();
  if (q.rules !== P.RULES_V) return bad('version', 'правила ' + q.rules);
  let begin, decks, slots, hr = null, n = 0, cls = 0;
  if (daily) {
    const o = isDay(q.d) ? orderOf(P, q.d) : null;
    if (!o || q.deal !== o.deck || q.form !== 'base') return bad('deal');
    begin = () => P.start(o.deal, 2); decks = [o.deck]; slots = [2, 2];
  } else {
    n = q.n;
    if (!int(n, 1, RATE.levels) || !int(q.map, 2, P.MAP_V + 1) || (q.form !== 'base' && q.form !== 'tall')) return bad('deal');
    let list = null;
    for (const fx of [true, false]) for (const pilot of [false, true]) for (const pool of new Set([P.poolAt(n), 0])) {
      if (list) break;
      try { const l = P.dealParts(n, q.form, {pilot, ver: q.map, pool, fx}); if (l.length && l[0].form === q.form && l.map(p => p.deck).join('+') === q.deal && P.verOf(l[0].deck) === q.map) list = l; } catch (e) { /* такой раздачи нет */ }
    }
    if (!list) return bad('deal');
    const mapped = /^m\d/.test(list[0].deck), L = mapped ? P.mapLevel(n, q.map) : null;
    cls = L && L.hard ? L.cls : 0;
    if (q.help === 'class') hr = P.helpRules({n, cls: P.mapLevel(n, P.MAP_V).cls, klass: 'b'});
    else if (q.help === 'ret2') hr = P.helpRules({n, returns: 'b'});
    if (q.help && !hr) return bad('help');
    slots = hr && hr.cap ? [hr.cap, hr.cap] : L ? L.cap : [2, 3];
    begin = i => P.startPart(list[i], slots[0]); decks = list.map(p => p.deck);
  }
  let i = 0, opened = false, last = 0, h = 0, r = 0, f = 0, xs = 0, shelved = 0, ser = 0, pairs = 0, k = 0, seg = -1, slowest = true;
  /* поле разобрано: от первого до последнего действия последней попытки на нём прошло не меньше 0,5 с на пару */
  const paced = () => { if (seg < 0 || last - seg < RATE.minPair * (s.tiles.length / 2 - 1)) slowest = false; seg = -1; };
  const open = j => { const st = begin(j); return opened ? P.widen(st, slots[1]) : st; };
  let s = open(0);
  for (const a of q.log) {
    if (++k % 64 === 0 && clock() - began > budget) return bad('slow');
    if (!Array.isArray(a) || a.length < 2 || a.length > 4 || typeof a[0] !== 'string' || a[0].length !== 1 || !a.slice(1).every(x => int(x, 0, 864e5))) return bad('log', 'действие ' + k + ': вид');
    if (a[1] < last || a[1] > q.time) return bad('log', 'действие ' + k + ': время');
    last = a[1]; if (seg < 0) seg = last;
    const fail = () => bad('log', 'действие ' + k + ': ' + a[0]);
    if (a[0] === 'p') { const x = P.pair(s, a[2], a[3]); if (x === s) return fail(); s = x; }
    else if (a[0] === 's') { const x = P.shelve(s, a[2]); if (x === s) return fail(); s = x; }
    else if (a[0] === 'u') { if (!int(a[2], 1, 999)) return fail(); for (let j = 0; j < a[2]; j++) { if (!s.prev) return fail(); s = P.undo(s); } r++; }
    else if (a[0] === 'h') { h++; s = P.snap(s); }
    else if (a[0] === 'f') {
      if (++f > RATE.mixes) return fail();
      let x = null;
      try { x = P.reshuffle(s, P.hashStr(decks[i] + ':' + s.shuffles)); } catch (e) { x = null; }
      if (!x || !x.state) return fail();
      s = x.state;
    }
    else if (a[0] === 'c') { if (s.cap >= slots[1]) return fail(); opened = true; s = P.widen(s, slots[1]); }
    else if (a[0] === 'z') { if (i < 1) return fail(); xs += s.shelved; s = open(i); seg = -1; }
    else if (a[0] === 'n') { if (!P.cleared(s) || i + 1 >= decks.length) return fail(); paced(); shelved += s.shelved + xs; xs = 0; ser += s.ser; pairs += s.tiles.length / 2; s = open(++i); }
    else return fail();
  }
  if (!P.cleared(s) || i !== decks.length - 1) return bad('log', 'расклад не разобран');
  paced();
  shelved += s.shelved + xs; ser += s.ser; pairs += s.tiles.length / 2;
  const lim = (hr && hr.lim) || {};
  if ((lim.r != null && r > lim.r) || (lim.f != null && f > lim.f) || (lim.h != null && h > lim.h)) return bad('help', 'помощи больше запаса');
  const base = {rv: q.rules, easy: false, r, n: daily ? 0 : n, pairs, ser, h, s: shelved, f, cls}, sc = P.score({...base, ms: q.time});
  if (sc.total !== q.score) return bad('score', 'по журналу ' + sc.total);
  if (sc.stars !== q.stars) return bad('stars', 'по журналу ' + sc.stars);
  if (q.time < RATE.minPair * pairs || !slowest) return bad('fast');
  if (q.time - last > RATE.tail) return bad('log', 'итог позже последнего хода');
  return {pairs, base, sc};
}

/* тело POST: объект нужного вида или null */
function readResult(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const daily = o.mode === 'daily';
  if (typeof o.u !== 'string' || !ID.test(o.u) || (!daily && o.mode !== 'level') || typeof o.pv !== 'string' || !PV.test(o.pv)) return null;
  if (o.attempt != null && (typeof o.attempt !== 'string' || !ID.test(o.attempt))) return null;
  if (!daily && o.attempt == null) return null;
  if (daily && !isDay(o.d)) return null;
  if (typeof o.deal !== 'string' || !o.deal || o.deal.length > RATE.deal || typeof o.form !== 'string' || o.form.length > 8) return null;
  if (!int(o.rules, 1, 99) || !int(o.time, 1, 864e5) || !int(o.score, 0, 1e7) || !int(o.stars, 1, 3)) return null;
  if (!Array.isArray(o.log) || !o.log.length || o.log.length > RATE.log) return null;
  if (o.help != null && o.help !== '' && o.help !== 'class' && o.help !== 'ret2') return null;
  if (o.wall != null && !int(o.wall, 0, 31536e6)) return null;
  return {wall: daily && o.wall != null ? o.wall : null, u: o.u, mode: o.mode, pv: o.pv, attempt: o.attempt ?? null, d: daily ? o.d : null, n: daily ? 0 : o.n, deal: o.deal, form: o.form, map: daily ? null : o.map, rules: o.rules,
    time: o.time, score: o.score, stars: o.stars, log: o.log, help: o.help || '', alias: o.alias, build: typeof o.build === 'string' && ID.test(o.build) ? o.build : '', easy: !!o.easy};
}
const levelKey = q => [q.n, q.deal, q.form, q.rules, q.map].join('|');

export function createRating({store, pures, perMinute = 30, now = Date.now, newId = randomUUID, cacheMs = RATE.cache}) {
  /* SV-05: лимит запросов — своя короткая запись, отдельно от чтения таблицы: подсчёты идут в снимке и с записями не спорят */
  const pass = (u, at, signal) => store.transaction(async tx => { const l = limit(await tx.hits([u]), [u], at, perMinute); if (l.wait) return l.wait; await tx.setHits(l.next, at); return 0; }, {signal});
  const gate = async (tx, u, at) => { const l = limit(await tx.hits([u]), [u], at, perMinute); return l.wait ? {wait: l.wait} : {done: async out => { await tx.setHits(l.next, at); return out; }}; };
  const wait = s => ({status: 429, json: {error: 'слишком часто'}, headers: {'retry-after': String(s)}});
  const ok = json => ({status: 200, json: {ok: true, ...json}}), no = (reason, more) => ({status: 200, json: {ok: false, reason, ...more}}), wrong = error => ({status: 400, json: {error}});
  /* память экземпляра: верх таблицы дня и счётчики отрезков живут cacheMs. Чужой результат виден в таблице не позже чем через этот срок;
     свой — сразу: принятый результат правит счётчики и сбрасывает верх, а игрок, которого нет в сохранённом верхе, но который в него попадает,
     читает таблицу заново. Числа от этого могут только запаздывать: счётчики за дату и по раскладу не убывают */
  const kept = new Map();
  const cached = async (key, at, ms, load) => {
    const c = kept.get(key);
    if (c && at >= c.at && at - c.at < ms) return c.v;
    const v = await load();
    if (ms > 0) { if (kept.size > 200) kept.clear(); kept.set(key, {at, v}); }
    return v;
  };
  const bump = (key, slot, by) => { const c = kept.get(key); if (!c) return; const x = c.v.find(e => e[0] === slot); if (x) x[1] += by; else { c.v.push([slot, by]); c.v.sort((a, b) => a[0] - b[0]); } };
  const sum = (slots, below = Infinity) => slots.reduce((n, e) => n + (e[0] < below ? e[1] : 0), 0);
  const pct = (slower, others) => Math.min(100, Math.max(0, Math.round(100 * slower / others)));
  const daySlots = (r, d, at) => cached('slots|' + d, at, cacheMs, () => r.daySlots(d));

  /* место и доля более медленных по строке row; считается в снимке до записи своей строки (adding — её ещё нет в таблице).
     Числа отдаются, только когда других игроков хватает (Q-13). Читаются счётчики отрезков и строки своего отрезка не медленнее игрока */
  async function dayNumbers(r, d, row, adding, at) {
    const slots = await daySlots(r, d, at), before = sum(slots), total = before + (adding ? 1 : 0), others = total - 1;
    if (others < RATE.others) return {};
    const b = slotOf(row.time), lower = sum(slots, b), c = await r.dayBefore(d, EDGE[b] * RK, rkOf(row.time, row.score), (row.time + 1) * RK);
    return {place: Math.min(total, lower + c.ahead + 1), total, faster: pct(before - lower - c.le, others)};
  }

  async function start(o, signal) {
    if (!o || typeof o !== 'object' || typeof o.u !== 'string' || !ID.test(o.u) || !isDay(o.d) || typeof o.pv !== 'string' || !PV.test(o.pv) || typeof o.deal !== 'string' || o.deal.length > RATE.deal) return wrong('нужны u, d, pv, deal');
    const at = now(), today = utcDay(at), build = typeof o.build === 'string' && ID.test(o.build) ? o.build : '';
    const P = await pures(o.pv), order = P && o.d === today ? orderOf(P, o.d) : null;
    return store.transaction(async tx => {
      const g = await gate(tx, o.u, at);
      if (g.wait) return wait(g.wait);
      if (!P || o.rules !== P.RULES_V) return g.done(no('version'));
      if (o.d !== today) return g.done(no('date', {today}));
      if (!order || order.deck !== o.deal || (o.form != null && o.form !== 'base')) return g.done(no('deal'));
      /* §8: старт отдаёт номер попытки, версию и время старта */
      const ver = {pv: o.pv, rules: P.RULES_V};
      const list = await tx.attempts(o.d, o.u), live = list.find(a => a.state === 'open'), placed = (await tx.day(o.d, o.u)) ? {placed: true} : {};
      if (live && !o.restart) return g.done(ok({attempt: live.attempt, t0: live.t0, d: o.d, ...ver, ...placed}));
      if (list.length >= RATE.tries) return g.done(no('many'));
      if (live) await tx.setAttempt({...live, d: o.d, u: o.u, state: 'closed'}, at);
      const fresh = {d: o.d, u: o.u, attempt: newId(), t0: at, state: 'open', deal: order.deck, build};
      await tx.setAttempt(fresh, at);
      return g.done(ok({attempt: fresh.attempt, t0: at, d: o.d, ...ver, ...placed}));
    }, {signal});
  }

  async function result(o, signal) {
    const q = readResult(o);
    if (!q) return wrong('результат чужого вида');
    const at = now(), daily = q.mode === 'daily';
    const pre = await store.transaction(async tx => {
      const g = await gate(tx, q.u, at);
      if (g.wait) return {out: wait(g.wait)};
      const was = q.attempt ? await tx.decision(q.u, q.attempt) : null;
      if (was) return g.done({out: ok({...JSON.parse(was), again: true})});
      return g.done({attempt: daily && q.attempt ? (await tx.attempts(q.d, q.u)).find(a => a.attempt === q.attempt) || null : null});
    }, {signal});
    if (pre.out) return pre.out;
    /* заказ без подтверждённого старта (играли без сети) — только личный рекорд; чужая или закрытая попытка в зачёт не идёт */
    if (daily && !q.attempt) return ok({status: 'personal', reason: 'nostart'});
    if (daily && !pre.attempt) return ok({status: 'rejected', reason: 'attempt'});
    if (daily && pre.attempt.state !== 'open') return ok({status: 'rejected', reason: 'closed'});
    /* сравнение ведётся по номерам кампании до предела: дальше хранить нечего */
    if (!daily && !int(q.n, 1, RATE.levels)) return ok({status: 'personal', reason: 'range'});

    const P = await pures(q.pv);
    let verdict = null, v = null, elapsed = 0, soft = '';
    if (!P) verdict = {status: 'rejected', reason: 'version'};
    else if (q.easy) verdict = {status: 'rejected', reason: 'easy'};
    else {
      /* журнал любого вида даёт отказ, а не сбой: решение сохраняется, повтор получает его же */
      try { v = verify(P, q); } catch (e) { v = {reason: 'log'}; }
      if (v.reason) verdict = {status: 'rejected', reason: v.reason};
      else if (daily) {
        elapsed = at - pre.attempt.t0;
        if (q.deal !== pre.attempt.deal) verdict = {status: 'rejected', reason: 'deal'};
        else if (q.time > elapsed + RATE.net || (q.wall != null && q.wall > elapsed + RATE.net)) verdict = {status: 'rejected', reason: 'clock'};
        else if (elapsed < RATE.minPair * v.pairs) verdict = {status: 'rejected', reason: 'fast'};
        /* поздний и опоздавший результат — отказ мягкий: у кого место за дату уже есть, тот получает обычный ответ повторной победы с этим местом */
        else if (at > Date.parse(q.d + 'T00:00:00Z') + DAY_MS + RATE.grace) soft = 'late';
        /* победа была, но результат шёл до сервера дольше допуска (не было связи, повторы после 429 и 503): время сервера уже не время партии.
           В таблицу он не идёт и место за дату не занимает — зачтётся следующая победа, проверенная в срок (§8). Игра без поля wall судится по-прежнему */
        else if (q.wall != null && elapsed - q.wall > RATE.delay) soft = 'delay';
      }
    }
    const alias = P ? aliasOf(P, q.alias) : '', k = daily ? null : levelKey(q);
    /* зачётное время — от старта до финиша по часам сервера, вместе с паузами; ничью решают очки, пересчитанные с этим временем (§8) */
    const fresh = !verdict && daily ? {alias, time: elapsed, score: P.score({...v.base, ms: elapsed}).total} : null, mark = fresh ? digest(q.d, q.log) : '';
    /* подсчёты — в снимке, до записи: таблица читается без блокировок и не спорит с чужими финишами */
    const seen = verdict ? {} : await store.read(async r => {
      if (daily) { const mine = await r.day(q.d, q.u); return {mine, nums: mine || !soft ? await dayNumbers(r, q.d, mine || fresh, !mine, at) : null}; }
      const mine = await r.level(k, q.u), slots = await cached('slots|' + k, at, cacheMs, () => r.levelSlots(k)), total = sum(slots), others = total - (mine ? 1 : 0);
      if (others < RATE.others) return {total};
      /* строго более медленные соперники: все, кроме тех, кто не медленнее, и кроме прежней, более медленной строки самого игрока */
      const b = slotOf(q.time), slower = total - sum(slots, b) - await r.levelRange(k, EDGE[b], q.time) - (mine && mine.time > q.time ? 1 : 0);
      return {total, faster: pct(slower, others)};
    }, {signal});
    let moved = null;
    const out = await store.transaction(async tx => {
      const was = await tx.decision(q.u, q.attempt);
      if (was) return {...JSON.parse(was), again: true};
      let out = verdict;
      if (daily) {
        /* попытку могли закрыть («Заново»), пока шла проверка: состояние читается заново, закрытая не принимается */
        const live = (await tx.attempts(q.d, q.u)).find(a => a.attempt === q.attempt);
        if (!live) return {status: 'rejected', reason: 'attempt'};
        if (live.state !== 'open') return {status: 'rejected', reason: 'closed'};
        if (!out) {
          const mine = await tx.day(q.d, q.u), owner = mine ? null : await tx.dayLog(q.d, mark);
          if (mine) out = {status: 'personal', reason: 'repeat', time: mine.time, ...(seen.mine ? seen.nums : {})};
          else if (soft) out = {status: 'personal', reason: soft};
          /* тот же журнал до миллисекунды уже зачтён другому игроку: в таблицу идёт только первый */
          else if (owner && owner !== q.u) out = {status: 'personal', reason: 'copy'};
          else {
            out = {status: 'accepted', time: fresh.time, ...(seen.mine ? {} : seen.nums)};
            await tx.addDay({d: q.d, u: q.u, attempt: q.attempt, ...fresh, rk: rkOf(fresh.time, fresh.score), slot: slotOf(fresh.time)}, at);
            if (!owner) await tx.setDayLog(q.d, mark, q.u, at);
          }
        }
        await tx.setAttempt({...live, d: q.d, u: q.u, state: out.status === 'rejected' ? 'bad' : 'done'}, at);
      } else if (!out) {
        const mine = await tx.level(k, q.u);
        out = {status: 'accepted', time: q.time, ...(seen.faster == null ? {} : {faster: seen.faster})};
        if (mine ? q.time < mine.time || (q.time === mine.time && q.score > mine.score) : seen.total < RATE.keep) {
          const add = slotOf(q.time), drop = mine ? slotOf(mine.time) : null;
          moved = add === drop ? null : {add, drop};
          await tx.setLevel({k, u: q.u, time: q.time, score: q.score}, at, moved || {add: null, drop: null});
        }
      }
      await tx.setDecision(q.u, q.attempt, JSON.stringify(out), at);
      return out;
    }, {signal});
    /* свой результат этот экземпляр учитывает сразу */
    if (daily && out.status === 'accepted' && !out.again) { kept.delete('top|' + q.d); bump('slots|' + q.d, slotOf(fresh.time), 1); }
    if (moved) { bump('slots|' + k, moved.add, 1); if (moved.drop != null) bump('slots|' + k, moved.drop, -1); }
    return ok(out);
  }

  async function board(query, signal) {
    const d = query.d, u = query.u;
    if (!isDay(d) || typeof u !== 'string' || !ID.test(u)) return wrong('нужны d и u');
    const at = now(), stop = await pass(u, at, signal);
    if (stop) return wait(stop);
    return ok(await store.read(async r => {
      const mine = await r.day(d, u), load = () => r.dayTop(d, RATE.top);
      let rows = await cached('top|' + d, at, cacheMs, load), slots = await daySlots(r, d, at);
      /* сохранённый верх старше результата игрока: он в нём должен быть, а его нет — читаем заново */
      if (mine && cacheMs > 0 && !rows.some(x => x.u === u) && (rows.length < RATE.top || rkOf(mine.time, mine.score) <= rkOf(rows.at(-1).time, rows.at(-1).score))) {
        kept.delete('top|' + d); kept.delete('slots|' + d); rows = await cached('top|' + d, at, cacheMs, load); slots = await daySlots(r, d, at);
      }
      const total = Math.max(sum(slots), rows.length);
      if (total - (mine ? 1 : 0) < RATE.others) return {open: false, ...(mine ? {placed: true} : {})};
      const top = [];
      for (const [i, x] of rows.entries()) {
        const same = i > 0 && rows[i - 1].time === x.time && rows[i - 1].score === x.score;
        top.push({place: same ? top[i - 1].place : i + 1, alias: aliasOut(x.alias), no: 1 + hash(d + ':' + x.u) % 999, time: x.time, score: x.score, ...(x.u === u ? {me: true} : {})});
      }
      const out = {open: true, total, top};
      if (mine && !top.some(x => x.me)) {
        const rk = rkOf(mine.time, mine.score), b = slotOf(mine.time), c = await r.dayBefore(d, EDGE[b] * RK, rk, rk);
        out.me = {place: Math.min(total, Math.max(top.length ? top.at(-1).place : 1, sum(slots, b) + c.ahead + 1)), alias: aliasOut(mine.alias), no: 1 + hash(d + ':' + u) % 999, time: mine.time, score: mine.score};
      }
      return out;
    }, {signal}));
  }

  /* ST-06: медиана времени сопоставимых результатов — справка, в счёт и в зачёт не входит */
  async function norm(query, signal) {
    const u = query.u, daily = query.mode !== 'level';
    if (typeof u !== 'string' || !ID.test(u)) return wrong('нужен u');
    let k = null;
    if (daily) { if (!isDay(query.d)) return wrong('нужна дата d'); }
    else {
      const n = +query.n, rules = +query.rules, map = +query.map;
      if (!int(n, 1, RATE.levels) || !int(rules, 1, 99) || !int(map, 1, 99) || typeof query.deal !== 'string' || !query.deal || query.deal.length > RATE.deal || typeof query.form !== 'string' || query.form.length > 8) return wrong('нужны n, deal, form, rules, map');
      k = levelKey({n, deal: query.deal, form: query.form, rules, map});
    }
    const at = now(), stop = await pass(u, at, signal);
    if (stop) return wait(stop);
    return ok(await cached('norm|' + (daily ? query.d : k), at, cacheMs, () => store.read(async r => {
      const slots = daily ? await daySlots(r, query.d, at) : await cached('slots|' + k, at, cacheMs, () => r.levelSlots(k)), count = sum(slots);
      if (count < RATE.norm) return {};
      /* середина ряда: по счётчикам находится её отрезок, из таблицы читаются только строки этого отрезка */
      const odd = count % 2, from = (count >> 1) - (odd ? 0 : 1);
      let skip = 0, lo = 0;
      for (const [b, n] of slots) { if (skip + n > from) { lo = b; break; } skip += n; }
      const l = daily ? await r.dayTimes(query.d, EDGE[lo] * RK, from - skip, odd ? 1 : 2) : await r.levelTimes(k, EDGE[lo], from - skip, odd ? 1 : 2);
      return l.length ? {median: Math.round(l.reduce((a, b) => a + b, 0) / l.length)} : {};
    }, {signal})));
  }

  const routes = {start: {method: 'POST', run: start}, result: {method: 'POST', run: result}, board: {method: 'GET', run: board}, norm: {method: 'GET', run: norm}};
  return {routes, bytes: LIMITS.bytes};
}
