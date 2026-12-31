/* ТЗ 3.2, этап 1: подписи полки (RK-01), перемешивание (RK-13), старые партии (MP-07, Q-12), события и эксперименты (AN-02, AN-03, §9.1), очередь отправки (SV-02, SV-05) */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PURE as P} from './pure.mjs';
import {mk, pyramid, row} from './helpers.mjs';
const js = v => JSON.parse(JSON.stringify(v));
const FIX = JSON.parse(readFileSync(new URL('./fixtures/saves-cf0fbe8.json', import.meta.url), 'utf8'));
const key = s => ({form: s.form, cap: s.cap, shelf: s.shelf, gone: s.gone.map(v => +v), shelved: s.shelved, shuffles: s.shuffles, faces: s.tiles.map(t => t.face), moves: P.moves(s).length, ser: s.ser, most: s.most, run: s.run});

/* ---------- RK-01 ---------- */
test('RK-01: подпись полки называет вместимость на двух языках', () => {
  assert.equal(P.say('ru', 'shelfCap', {n: 1}), 'Полка · 1 место');
  assert.equal(P.say('ru', 'shelfCap', {n: 2}), 'Полка · 2 места');
  assert.equal(P.say('ru', 'shelfCap', {n: 3}), 'Полка · 3 места');
  assert.equal(P.say('en', 'shelfCap', {n: 1}), 'Shelf · 1 slot');
  assert.equal(P.say('en', 'shelfCap', {n: 3}), 'Shelf · 3 slots');
  assert.equal(P.TXT.ru.moreShort, 'Место'); assert.equal(P.TXT.en.moreShort, 'Slot');
});
test('RK-01, Q-01: №29 можно расширить до трёх мест, №30 — два места без расширения, №50 — одно', () => {
  assert.deepEqual(P.mapLevel(29).cap, [2, 3]);
  assert.deepEqual(P.mapLevel(30).cap, [2, 2]);
  assert.deepEqual(P.mapLevel(50).cap, [1, 1]);
});
test('RK-01: третье место предлагается в тупике, только когда решатель подтвердил разборку с ним', () => {
  /* столбик из трёх разных пар: две плитки на полке, третья закрывает остальные — с тремя местами разбирается */
  const col = [0, 1, 2, 0, 1, 2].map((f, i) => ({x: 0, y: 0, z: 5 - i}));
  let s = P.start(mk([0, 1, 2, 0, 1, 2], col), 2);
  s = P.shelve(s, 0); s = P.shelve(s, 1);
  assert.equal(P.stuck(s), true);
  assert.equal(P.slotSaves(s, 3, 20000), true);
  /* четыре разные плитки друг на друге над своими парами: и третьего места мало */
  const col2 = [0, 1, 2, 3, 0, 1, 2, 3].map((f, i) => ({x: 0, y: 0, z: 7 - i}));
  let d = P.start(mk([0, 1, 2, 3, 0, 1, 2, 3], col2), 2);
  d = P.shelve(d, 0); d = P.shelve(d, 1);
  assert.equal(P.stuck(d), true);
  assert.equal(P.slotSaves(d, 3, 20000), false);
  /* расширять некуда — спасения нет */
  assert.equal(P.slotSaves(P.widen(s), 3, 20000), false);
  /* решателю не хватило просмотров: ответа нет, место не обещается */
  const big = P.start(P.dealLevel(47, 'base'), 2);
  assert.equal(P.slotSaves(big, 3, 1), false);
});

/* ---------- RK-13 ---------- */
const wander = (seed, cap, steps = 8) => {
  let st = P.start(P.deal(pyramid(), 6, seed), cap); const r = P.rng(seed + 1);
  for (let k = 0; k < steps; k++) {
    const ps = P.pairs(st);
    if (ps.length && r() < .6) { const [a, b] = ps[Math.floor(r() * ps.length)]; st = P.pair(st, a, b); }
    else { const f = st.tiles.findIndex((t, i) => !st.gone[i] && !st.shelf.includes(i) && P.free(st.tiles, st.gone, i)); if (f >= 0) st = P.shelve(st, f); }
  }
  return st;
};
test('RK-13: после перемешивания позиция разбирается с настоящей полкой — одно, два и три места, в том числе полная полка', () => {
  let full = 0;
  for (const cap of [1, 2, 3]) for (let s = 0; s < 200; s++) {
    const st = wander(s, cap), q = P.reshuffle(st, s);
    assert.ok(q, 'перемешивание не получилось: ' + cap + '/' + s);
    if (st.shelf.length === cap) full++;
    assert.equal(q.state.cap, cap); assert.deepEqual(q.state.shelf, st.shelf); assert.deepEqual(q.state.gone, st.gone);
    const end = P.run(q.state, q.plan);
    assert.ok(end && P.cleared(end), 'план не разбирает: ' + cap + '/' + s);
    assert.equal(end.cap, cap, 'план расширил полку');
    assert.equal(q.state.shuffles, st.shuffles + 1);
  }
  assert.ok(full > 50, 'мало положений с полной полкой: ' + full);
});
test('RK-13: снятые пары остаются снятыми, набор рисунков прежний; исходное положение не меняется', () => {
  const st = wander(5, 2), was = JSON.stringify({...st, prev: null}), q = P.reshuffle(st, 9);
  assert.equal(JSON.stringify({...st, prev: null}), was);
  const bag = x => x.tiles.filter((t, i) => !x.gone[i] || x.shelf.includes(i)).map(t => t.face).sort((a, b) => a - b);
  assert.deepEqual(bag(q.state), bag(st));
  st.gone.forEach((g, i) => { if (g) assert.equal(q.state.tiles[i].face, st.tiles[i].face); });
});
test('RK-13: сбой раздачи возвращает null, а не испорченное положение', () => {
  /* нечётный набор рисунков разобрать нельзя: такого положения игра не создаёт, но сбой не должен ломать партию */
  const odd = P.start(mk([0, 0, 1, 2], [{x: 0, y: 0, z: 0}, {x: 2, y: 0, z: 0}, {x: 4, y: 0, z: 0}, {x: 6, y: 0, z: 0}]), 2);
  assert.equal(P.reshuffle(odd, 1), null);
});

/* ---------- MP-07, Q-12 ---------- */
test('MP-07, Q-12: партии сборки cf0fbe8 (основная, повтор, трудная) открываются на том же ходу и по своей карте', () => {
  for (const name of ['main', 'again', 'hard']) {
    const {rec, key: want} = FIX[name], b = P.restoreGame(js(rec));
    assert.ok(b, name + ' не открылась');
    assert.deepEqual(key(b.state), want, name);
    assert.equal(b.c.mode, rec.mode); assert.equal(b.c.deck, rec.deck); assert.equal(P.verOf(b.c.deck), 3);
    assert.equal(b.c.rv, 3, 'правила партии — версии 3'); assert.equal(b.c.h, 1); assert.equal(b.c.u, 2); assert.equal(b.c.ms, 54321);
    assert.equal(!!b.c.ns, false, 'серии этой партии считаются');
    /* следующий ход возможен, запись после него читается и несёт ту же версию правил и те же рисунки */
    const p = P.pairs(b.state)[0], next = p ? P.pair(b.state, ...p) : P.shelve(b.state, b.state.tiles.findIndex((t, i) => P.open(b.state, i) && !b.state.shelf.includes(i)));
    assert.notEqual(next, b.state, name + ': хода нет');
    const again = js(P.packGame(b.c, next)), back = P.restoreGame(again);
    assert.equal(again.rv, 3); assert.deepEqual(again.faces, rec.faces); assert.equal(again.deck, rec.deck);
    assert.deepEqual(key(back.state), key(next));
  }
  assert.equal(P.restoreGame(js(FIX.main.rec)).c.multi.list.length, 2);
  assert.equal(P.restoreGame(js(FIX.hard.rec)).state.cap, 2);
});
test('MP-07: версия правил хранится в записи; партия без серий — правила версии 2; чужая версия не выдумывается', () => {
  const s = P.pair(P.start(P.dealLevel(4, 'base')), ...P.pairs(P.start(P.dealLevel(4, 'base')))[0]), c = {mode: 'main', id: 'p1', deck: 'level:4', sil: 3, lvl: 4, ms: 10};
  assert.equal(P.RULES_V, 4);
  assert.equal(js(P.packGame(c, s)).rv, 3);                      /* у партии без версии — правила 3: так писала сборка до версии 4 */
  assert.equal(js(P.packGame({...c, rv: 4}, s)).rv, 4);
  assert.equal(P.restoreGame(js(P.packGame({...c, rv: 2, ns: true}, s))).c.rv, 2);
  const old = js(P.packGame(c, s)); delete old.rv; delete old.sc;
  const b = P.restoreGame(old); assert.equal(b.c.rv, 2); assert.equal(b.c.ns, true);
  assert.equal(P.restoreGame({...js(P.packGame(c, s)), rv: 99}).c.rv, 4);
});
test('AN-03: возвраты считаются отдельно от отмотанных шагов и переживают запись', () => {
  const s0 = P.start(P.dealLevel(4, 'base')), s = P.pair(s0, ...P.pairs(s0)[0]), c = {mode: 'main', id: 'p1', deck: 'level:4', sil: 3, lvl: 4, ms: 10, u: 3, r: 1};
  const b = P.restoreGame(js(P.packGame(c, s)));
  assert.equal(b.c.u, 3); assert.equal(b.c.r, 1);
  assert.deepEqual([P.partResult(s, c).u, P.partResult(s, c).r], [3, 1]);
  /* один возврат из тупика на три шага: один расход, три отмотанных хода */
  const f = P.winFacts({r: 1, u: 3, m: 4}, {tries: 2, stars: 2});
  assert.deepEqual(f, {attempt: 2, no_returns: false, returns: 1, steps_rewound: 3, max_series: 4, stars: 2, help_mode: 'free'});
  assert.equal(P.winFacts({r: 0, u: 0, m: 1}, {tries: 1, stars: 3}).no_returns, true);
});

/* ---------- §9.1: дата, источник, тестировщик ---------- */
test('Q-28: дата события считается в поясе первого визита, а не по часам устройства', () => {
  const t = Date.UTC(2026, 11, 24, 21, 30);                 /* 21:30 UTC */
  assert.equal(P.dayIn(t, 180), '2026-12-25');              /* Москва: уже 25-е */
  assert.equal(P.dayIn(t, 0), '2026-12-24');
  assert.equal(P.dayIn(t, -300), '2026-12-24');
  assert.equal(P.dayIn(Date.UTC(2026, 11, 24, 20, 59, 59), 180), '2026-12-24');
  assert.equal(P.dayIn(Date.UTC(2026, 11, 24, 21, 0, 0), 180), '2026-12-25');
});
test('§9.1: источник — метка utm_source, иначе сайт перехода, иначе direct; свой сайт источником не считается', () => {
  assert.equal(P.sourceOf({utm: 'Telegram', ref: 'https://vk.com/x', host: 'rock-n-rol-23.github.io'}), 'telegram');
  assert.equal(P.sourceOf({utm: '', ref: 'https://vk.com/feed?x=1', host: 'rock-n-rol-23.github.io'}), 'vk.com');
  assert.equal(P.sourceOf({ref: 'https://rock-n-rol-23.github.io/izraztsy/', host: 'rock-n-rol-23.github.io'}), 'direct');
  assert.equal(P.sourceOf({ref: 'мусор', host: 'a.b'}), 'direct');
  assert.equal(P.sourceOf({}), 'direct');
  assert.equal(P.sourceOf({utm: '<script>alert(1)</script>'.repeat(5)}).length <= 40, true);
  assert.equal(/^[a-z0-9._-]+$/.test(P.sourceOf({utm: 'A b/c?d=<e>'})), true);
});
test('AN-02: тестировщик — флаги в адресе, ?test, отладочная сборка или свой компьютер', () => {
  assert.equal(P.isTester({host: 'rock-n-rol-23.github.io'}), false);
  assert.equal(P.isTester({host: 'localhost'}), true);
  assert.equal(P.isTester({host: '127.0.0.1'}), true);
  assert.equal(P.isTester({host: 'rock-n-rol-23.github.io', flags: true}), true);
  assert.equal(P.isTester({host: 'rock-n-rol-23.github.io', test: true}), true);
  assert.equal(P.isTester({host: '192.168.1.5', debug: true}), true);
});

/* ---------- AN-02: эксперименты ---------- */
const DEF = {ver: 1, on: true, arms: {a: 1, b: 1}, off: 'a'};
test('AN-02: назначение по долям, одно и то же число — один вариант', () => {
  assert.equal(P.expPick({a: 1, b: 1}, 0), 'a'); assert.equal(P.expPick({a: 1, b: 1}, .49), 'a'); assert.equal(P.expPick({a: 1, b: 1}, .5), 'b'); assert.equal(P.expPick({a: 1, b: 1}, .999), 'b');
  assert.equal(P.expPick({a: 3, b: 1}, .74), 'a'); assert.equal(P.expPick({a: 3, b: 1}, .76), 'b');
  assert.equal(P.expPick({a: 0, b: 1}, .1), 'b');
  let b = 0; const r = P.rng(7); for (let i = 0; i < 4000; i++) b += P.expPick({a: 1, b: 1}, r()) === 'b';
  assert.ok(Math.abs(b - 2000) < 150, 'перекос: ' + b);
});
test('AN-02: группа назначается один раз и не меняется при перезапуске', () => {
  const s0 = P.newExps({tz: 180, d0: '2026-12-24', src: 'direct'});
  const q1 = P.expAssign(s0, 'ws', DEF, {r: .9, date: '2026-12-24'});
  assert.equal(q1.v, 'b'); assert.equal(q1.fresh, true); assert.deepEqual(q1.store.a.ws, {v: 'b', ver: 1, at: '2026-12-24'});
  const q2 = P.expAssign(P.readExps(js(q1.store)), 'ws', DEF, {r: .1, date: '2026-12-30'});
  assert.equal(q2.v, 'b'); assert.equal(q2.fresh, false); assert.equal(q2.store.a.ws.at, '2026-12-24');
  /* эксперимент закончен и выключен: назначенный игрок остаётся в своей группе, пока версия та же */
  assert.equal(P.expAssign(q1.store, 'ws', {...DEF, on: false}, {r: .1, date: '2026-12-31'}).v, 'b');
  /* новая версия эксперимента — новое назначение */
  const q3 = P.expAssign(q1.store, 'ws', {...DEF, ver: 2}, {r: .1, date: '2027-01-05'});
  assert.equal(q3.v, 'a'); assert.equal(q3.fresh, true); assert.equal(q3.store.a.ws.ver, 2);
});
test('AN-02: выключенный эксперимент даёт всем один вариант и ничего не записывает; принудительный вариант — только для проверки', () => {
  const s0 = P.newExps({tz: 0, d0: '2026-12-24', src: 'direct'});
  const off = P.expAssign(s0, 'ws', {...DEF, on: false, off: 'b'}, {r: .1, date: '2026-12-24'});
  assert.equal(off.v, 'b'); assert.equal(off.fresh, false); assert.equal(off.store, s0);
  const forced = P.expAssign(s0, 'ws', DEF, {r: .1, date: '2026-12-24', force: 'b'});
  assert.equal(forced.v, 'b'); assert.equal(forced.fresh, false); assert.equal(forced.store, s0);
  /* неизвестный вариант в адресе не принимается */
  assert.equal(P.expAssign(s0, 'ws', {...DEF, on: false}, {r: .1, date: '2026-12-24', force: 'zzz'}).v, 'a');
});
test('AN-02: старый и технический профиль в сравнение не попадает: получает контрольный вариант и помечен', () => {
  const s0 = P.newExps({tz: 0, d0: null, src: 'direct', old: 1});
  const q = P.expAssign(s0, 'ws', DEF, {r: .9, date: '2026-12-24', ok: false});
  assert.equal(q.v, 'a'); assert.equal(q.fresh, false); assert.deepEqual(q.store.a.ws, {v: 'a', ver: 1, at: '2026-12-24', out: 1});
  assert.deepEqual(P.expFields(q.store, {ws: DEF}), {experiment_id: null, variant: null});
  assert.equal(P.expAssign(q.store, 'ws', DEF, {r: .9, date: '2026-12-25'}).v, 'a');
});
test('AN-02: в события идут эксперимент и группа; без назначения — null', () => {
  const s0 = P.newExps({tz: 0, d0: '2026-12-24', src: 'direct'});
  assert.deepEqual(P.expFields(s0, {ws: DEF}), {experiment_id: null, variant: null});
  const s1 = P.expAssign(s0, 'ws', DEF, {r: .9, date: '2026-12-24'}).store;
  assert.deepEqual(P.expFields(s1, {ws: DEF}), {experiment_id: 'ws', variant: 'b'});
  const s2 = P.expAssign(s1, 'daily', DEF, {r: .1, date: '2026-12-24'}).store;
  assert.deepEqual(P.expFields(s2, {ws: DEF, daily: DEF}), {experiment_id: 'daily,ws', variant: 'a,b'});
  /* записи о неизвестном эксперименте в события не идут */
  assert.deepEqual(P.expFields(s2, {ws: DEF}), {experiment_id: 'ws', variant: 'b'});
});
test('AN-02: испорченная запись экспериментов читается как пустая, пояс и дата первого визита проверяются', () => {
  assert.equal(P.readExps(null), null); assert.equal(P.readExps('x'), null); assert.equal(P.readExps({tz: 'a'}), null);
  const o = P.readExps({tz: 180, d0: '2026-12-24', src: 'vk.com', test: 1, a: {ws: {v: 'b', ver: 1, at: '2026-12-24'}, bad: {v: 5}, x: null}});
  assert.deepEqual(o, {tz: 180, d0: '2026-12-24', src: 'vk.com', test: 1, old: 0, a: {ws: {v: 'b', ver: 1, at: '2026-12-24'}}});
  assert.equal(P.readExps({tz: 5000, d0: 'вчера', src: 7, a: []}).tz, 0);
  assert.equal(P.readExps({tz: 60, d0: 'вчера', src: 7}).d0, null);
});

/* ---------- SV-02, SV-05: очередь отправки ---------- */
test('SV-02: повтор отправки идёт с растущим интервалом, не чаще раза в 10 секунд и не реже раза в 10 минут', () => {
  const d = [1, 2, 3, 4, 5, 6, 7, 8, 20].map(k => P.backoff(k));
  assert.deepEqual(d.slice(0, 4), [10000, 20000, 40000, 80000]);
  for (let i = 1; i < d.length; i++) assert.ok(d[i] >= d[i - 1]);
  assert.equal(d[d.length - 1], 600000);
  assert.equal(P.backoff(0), 10000);
});
test('SV-05: приёмник назвал срок (Retry-After) — ждём его; 429 без срока откладывает не меньше чем на минуту', () => {
  assert.equal(P.holdFor(429, '30', 1), 30000);
  assert.equal(P.holdFor(503, '20', 2), 20000);
  assert.equal(P.holdFor(429, null, 1), 60000);
  assert.equal(P.holdFor(429, 'x', 5), 160000);
  assert.equal(P.holdFor(429, '100000', 1), 3600000);
  assert.equal(P.holdFor(429, '1', 1), 10000);
  assert.equal(P.holdFor(503, null, 2), 20000);
  assert.equal(P.holdFor(0, null, 3), 40000);
});
test('SV-02: из очереди уходят только подтверждённые события; повтор того же пакета ничего не теряет', () => {
  const q = [{id: 'a'}, {id: 'b'}, {id: 'c'}];
  assert.deepEqual(P.acked(q, ['a', 'b']), [{id: 'c'}]);
  assert.deepEqual(P.acked(q, []), q);
  assert.deepEqual(P.acked(P.acked(q, ['a']), ['a']), [{id: 'b'}, {id: 'c'}]);
  assert.deepEqual(P.batch(q, 2).map(e => e.id), ['a', 'b']);
});
test('SV-05: пакет ограничен и числом событий, и размером: не больше 50 КБ, одно событие уходит всегда', () => {
  const ev = i => ({id: 'p' + i, e: 'pair_removed', note: 'я'.repeat(300)}), q = Array.from({length: 300}, (_, i) => ev(i));
  const b = P.batch(q), bytes = new TextEncoder().encode(JSON.stringify({events: b})).length;
  assert.ok(b.length > 10 && b.length < 100, 'в пакете ' + b.length);
  assert.ok(bytes <= 50000, 'байт ' + bytes);
  assert.deepEqual(b.map(e => e.id), q.slice(0, b.length).map(e => e.id));
  assert.equal(P.batch(Array.from({length: 300}, (_, i) => ({id: 'p' + i}))).length, 100);
  assert.equal(P.batch([{id: 'big', x: 'z'.repeat(90000)}, {id: 'b'}]).length, 1);
  assert.equal(P.batch([]).length, 0);
});
test('SV-02: ответ приёмника решает судьбу пакета: 2xx — убрать, 400 — делить и выбросить негодное, остальное — ждать', () => {
  assert.deepEqual(P.sendPlan({status: 200, n: 40, fails: 3, size: 5}), {ack: true, drop: false, fails: 0, size: 100, wait: 0});
  assert.deepEqual(P.sendPlan({status: 204, n: 1}), {ack: true, drop: false, fails: 0, size: 100, wait: 0});
  /* 400 на весь пакет: пополам, пока не останется одно событие; оно выбрасывается, очередь идёт дальше */
  assert.deepEqual(P.sendPlan({status: 400, n: 100, size: 100}), {ack: false, drop: false, fails: 0, size: 50, wait: 0});
  assert.deepEqual(P.sendPlan({status: 400, n: 3, size: 3}), {ack: false, drop: false, fails: 0, size: 2, wait: 0});
  assert.deepEqual(P.sendPlan({status: 400, n: 1, size: 1}), {ack: true, drop: true, fails: 0, size: 100, wait: 0});
  let n = 100, steps = 0; while (n > 1) { n = P.sendPlan({status: 400, n, size: n}).size; steps++; } assert.equal(steps, 7);
  /* нет сети, 429, 503: пакет остаётся, пауза растёт */
  assert.deepEqual(P.sendPlan({status: 0, n: 10, fails: 0, size: 100}), {ack: false, drop: false, fails: 1, size: 100, wait: 10000});
  assert.deepEqual(P.sendPlan({status: 503, n: 10, fails: 1, size: 50}), {ack: false, drop: false, fails: 2, size: 50, wait: 20000});
  assert.deepEqual(P.sendPlan({status: 429, n: 10, retryAfter: '45', fails: 0}), {ack: false, drop: false, fails: 1, size: 100, wait: 45000});
  assert.equal(P.sendPlan({status: 429, n: 10, fails: 0}).wait, 60000);
});
test('§9.1: негодное время не роняет запись события: даты у него нет', () => {
  assert.equal(P.dayIn(NaN, 180), null);
  assert.equal(P.dayIn(Infinity, 0), null);
  assert.equal(P.dayIn(0, 0), '1970-01-01');
});

/* ---------- UI-11 ---------- */
test('UI-11: на №4 и №6 плитка не мельче, чем в сборке cf0fbe8, рамка та же', () => {
  /* размеры сборки cf0fbe8: форма, окно → плитка, рамка, подписи. Одно отступление: высокая форма на 360×640 была 44,
     с низом 132 (воздух под кнопками помощи) она 42 — поэтому новый расклад в таком окне берёт общую форму с плиткой 48 */
  const was = [['base', 360, 640, 48, 'portrait', false], ['base', 844, 390, 56, 'wide', true], ['tall', 360, 640, 42, 'portrait', false], ['tall', 844, 390, 35, 'wide', true],
    ['base', 320, 568, 42, 'portrait', false], ['base', 412, 915, 55, 'portrait', true], ['base', 1280, 800, 106, 'wide', true], ['tall', 412, 915, 55, 'portrait', true]];
  const forms = new Set([4, 6].flatMap(n => P.mapLevel(n).variants.map(v => v.form)));
  for (const [form, w, h, T, frame, labels] of was) {
    assert.ok(forms.has(form), form);
    const f = P.fitShape(w, h, P.BOXES[form], w < 900);
    assert.ok(f.T >= T, `${form} ${w}×${h}: ${f.T} < ${T}`); assert.equal(f.frame, frame); assert.equal(f.labels, labels);
  }
  { const r = P.fit(360, 640); assert.equal(r.shape, 'base'); assert.ok(r.T >= 44, `новый расклад на 360×640: ${r.T}`); }
  /* компактный низ вертикальной рамки — 132: 7 до полки, места 58, просвет 8, кнопка 47, 12 до края окна */
  assert.equal(P.fitShape(360, 640, P.BOXES.base, true).tools.h, 132);
});

/* ---------- замечания независимой проверки этапа 1 ---------- */
const tallyOf = (c, s) => { const r = [...(c.multi ? c.multi.res : []), P.partResult(s, c)], sum = k => r.reduce((a, q) => a + (q[k] || 0), 0); return {s: sum('s'), f: sum('f'), h: sum('h'), u: sum('u'), r: sum('r'), rq: +r.some(q => q.rq), m: 0}; };
test('AN-03: запись прежней сборки с отмотанными ходами и без числа возвратов — возвраты «неизвестно», а не «без возвратов»', () => {
  for (const name of ['main', 'again', 'hard']) {
    const b = P.restoreGame(js(FIX[name].rec));
    assert.equal(b.c.u, 2); assert.equal(b.c.r, undefined); assert.equal(b.c.rq, 1, name);
    const f = P.winFacts(tallyOf(b.c, b.state));
    assert.equal(f.returns, null); assert.equal(f.no_returns, false); assert.equal(f.steps_rewound, 2);
    /* отметка переживает запись и чтение, даже когда новая сборка уже добавила свой возврат */
    const again = P.restoreGame(js(P.packGame({...b.c, u: 3, r: 1}, b.state)));
    assert.equal(again.c.rq, 1); assert.equal(P.winFacts(tallyOf(again.c, again.state)).returns, null);
  }
  /* партия без отмотанных ходов и партия новой сборки считаются как раньше */
  const s = P.start(mk([0, 0, 1, 1], row(0, 2, 4, 6)));
  assert.deepEqual(P.winFacts(tallyOf({}, s)), {attempt: 1, no_returns: true, returns: 0, steps_rewound: 0, max_series: 0, stars: 0, help_mode: 'free'});
  const f = P.winFacts(tallyOf({u: 4, r: 2}, s));
  assert.equal(f.returns, 2); assert.equal(f.no_returns, false);
});
test('AN-03, RK-04: помощь, потраченная на поле до его перезапуска, остаётся в итоге попытки', () => {
  const s = P.start(mk([0, 0, 1, 1], row(0, 2, 4, 6)));
  /* до «Заново» на поле: 2 откладывания и 1 перемешивание, 3 отмены; после перезапуска поле чистое, счётчики партии прежние */
  const r = P.partResult(s, {h: 1, u: 3, r: 3, xs: 2, xf: 1});
  assert.equal(r.s, 2); assert.equal(r.f, 1); assert.equal(r.h, 1); assert.equal(r.u, 3); assert.equal(r.r, 3);
  const m = P.restoreGame(js(FIX.main.rec)), b = P.restoreGame(js(P.packGame({...m.c, xs: 2, xf: 1}, m.state)));
  assert.equal(b.c.xs, 2); assert.equal(b.c.xf, 1);
  assert.equal(P.partResult(b.state, b.c).s, m.state.shelved + 2); assert.equal(P.partResult(b.state, b.c).f, m.state.shuffles + 1);
  const f = P.winFacts({...tallyOf({h: 1, u: 3, r: 3, xs: 2, xf: 1}, s)});
  assert.equal(f.no_returns, false); assert.equal(f.returns, 3);
});
test('RK-13: перемешивание не оставляет поле прежним; если иной раскладки нет, расхода нет', () => {
  /* одна пара на поле: переложить нечего */
  const one = P.start(mk([0, 0], row(0, 2)));
  for (let seed = 0; seed < 30; seed++) { const q = P.reshuffle(one, seed); assert.ok(q && q.same && !q.state, 'зерно ' + seed); }
  /* две пары: раскладка всегда другая, счёт перемешиваний растёт только у настоящего перемешивания */
  const two = P.start(mk([0, 1, 0, 1], row(0, 2, 4, 6)));
  let moved = 0;
  for (let seed = 0; seed < 60; seed++) {
    const q = P.reshuffle(two, seed);
    assert.ok(q, 'зерно ' + seed);
    if (q.same) continue;
    moved++;
    assert.notDeepEqual(q.state.tiles.map(t => t.face), two.tiles.map(t => t.face));
    assert.equal(q.state.shuffles, 1);
  }
  assert.ok(moved > 50, 'перемешалось ' + moved + ' из 60');
  /* четыре одинаковые плитки: любая раскладка та же */
  const flat = P.start(mk([0, 0, 0, 0], row(0, 2, 4, 6)));
  assert.equal(P.reshuffle(flat, 3).same, true);
});
test('SV-07: экран «Что хранит игра» называет награды, попытку, метку ссылки и группу проверки', () => {
  for (const w of ['наград', 'звани', 'попытк', 'utm_source', 'групп']) assert.ok(P.TXT.ru.dataWhat.includes(w), w);
  for (const w of ['awards', 'ranks', 'attempt', 'utm_source', 'group']) assert.ok(P.TXT.en.dataWhat.includes(w), w);
});
test('очередь: срок ожидания дальше часа от «сейчас» недействителен', () => {
  const now = 1.8e12;
  assert.equal(P.holdLeft(0, now), 0); assert.equal(P.holdLeft(now - 1, now), 0);
  assert.equal(P.holdLeft(now + 6e4, now), 6e4); assert.equal(P.holdLeft(now + 36e5, now), 36e5);
  assert.equal(P.holdLeft(now + 36e5 + 1, now), 0); assert.equal(P.holdLeft(now + 365 * 864e5, now), 0);
});
test('dead_end: ключ положения один и тот же после записи и чтения и меняется с ходом', () => {
  const s = P.start(mk([0, 1, 1, 0], row(0, 2, 4, 6))), a = P.pair(s, 0, 3);
  assert.equal(P.posKey(a), P.posKey(P.pair(s, 0, 3))); assert.notEqual(P.posKey(a), P.posKey(s));
  assert.equal(P.posKey(P.undo(a)), P.posKey(s));
  const m = P.restoreGame(js(FIX.main.rec));
  assert.equal(P.restoreGame(js(P.packGame({...m.c, de: P.posKey(m.state)}, m.state))).c.de, P.posKey(m.state));
});
test('очередь (§9.1): при переполнении первыми уходят нажатия, потом прочие события, за ними пары и полка; первый запуск, группа и события расклада — последними', () => {
  const ev = (e, i) => ({e, id: e + i});
  const list = [ev('first_open', 0), ev('experiment_assigned', 0), ev('board_start', 0), ...Array.from({length: 40}, (_, i) => ev(['tile_tap', 'blocked_tap', 'pair_removed', 'help_used'][i % 4], i)), ev('tile_shelved', 0), ev('board_win', 0)];
  assert.equal(P.trimQueue(list, 100), list);
  /* 45 событий, лишних 15: уходят 15 самых старых нажатий из 20; пары, полка и прочие целы, порядок прежний */
  const cut = P.trimQueue(list, 30);
  assert.equal(cut.length, 30);
  assert.equal(cut.filter(q => q.e === 'tile_tap' || q.e === 'blocked_tap').length, 5);
  assert.equal(cut.filter(q => q.e === 'pair_removed').length, 10); assert.equal(cut.filter(q => q.e === 'help_used').length, 10);
  assert.deepEqual(cut.map(q => q.id), list.filter(q => cut.includes(q)).map(q => q.id));
  /* нажатий не осталось — уходят прочие (help_used), пары и полка ещё целы */
  const mid = P.trimQueue(list, 19);
  assert.equal(mid.filter(q => /tap/.test(q.e)).length, 0); assert.equal(mid.filter(q => q.e === 'help_used').length, 4); assert.equal(mid.filter(q => q.e === 'pair_removed').length, 10); assert.ok(mid.some(q => q.e === 'tile_shelved'));
  /* прочих не осталось — уходят пары и полка, самые старые первыми; защищённые события держатся до конца */
  const low = P.trimQueue(list, 8);
  assert.deepEqual(low.map(q => q.e), ['first_open', 'experiment_assigned', 'board_start', 'pair_removed', 'pair_removed', 'pair_removed', 'tile_shelved', 'board_win']);
  assert.deepEqual(P.trimQueue(list, 4).map(q => q.e), ['first_open', 'experiment_assigned', 'board_start', 'board_win']);
  assert.deepEqual(P.trimQueue(list, 2).map(q => q.e), ['board_start', 'board_win']);
  /* любое событие расклада board_* защищено так же, как начало и победа */
  const b = [ev('board_lose', 0), ev('pair_removed', 0), ev('tile_tap', 0), ev('nav', 0)];
  assert.deepEqual(P.trimQueue(b, 1).map(q => q.e), ['board_lose']);
});
