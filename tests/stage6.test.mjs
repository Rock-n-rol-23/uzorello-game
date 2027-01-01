/* Этап 6 ТЗ 3.2 (часть без сервера и новой графики) и стенд видео 5Б */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {PURE as P} from './pure.mjs';
import {NODES} from '../tools/wv-lib.mjs';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lum = c => { const v = c.map(x => x / 255).map(v => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const vars = k => Object.fromEntries(P.THEME_VARS.map((n, i) => [n, P.THEMES[k][i]]));

test('закрытая плитка: тёмный тон глазури под затемнением держит контраст с плиткой не ниже 4,3:1 во всех палитрах (порог для графики 3:1)', () => {
  let min = 99;
  for (const k of Object.keys(P.THEMES)) {
    const v = vars(k), a = +v['t-dim-a'], dim = hex(v['t-dim']), under = c => hex(c).map((x, i) => x * (1 - a) + dim[i] * a);
    for (const f of ['t-face', 't-face2']) for (let g = 1; g <= 6; g++) { const c = cr(under(v[f]), under(v['gd' + g])); min = Math.min(min, c); assert.ok(c >= 4.3, `${k} ${f} gd${g}: ${c.toFixed(2)}`); }
  }
  /* комментарий у .tile.lock называет тот же порог, что проверяет тест */
  assert.match(page, /\.tile\.lock \{/); assert.match(page, /не ниже 4,3:1/); assert.ok(min >= 4.3 && min < 4.5, 'порог в комментарии устарел: ' + min.toFixed(2));
});

/* ───── 5Б: доступ за видео, стенд (MON-03…MON-05) ───── */
const D = '2026-12-24';
const offered = () => P.bonusOffer(P.bonusDay(P.bonusDay(P.newBonus(), '2026-12-23'), D), 'pabc', D);

test('MON-04: доступ за видео выдаётся по подтверждению с ключом; два подтверждения с одним ключом дают один доступ', () => {
  const b = offered(), g = P.bonusGrant(b, 'pabc', 'video', 'k1');
  assert.equal(g.st, 'granted'); assert.equal(g.src, 'video'); assert.deepEqual(g.keys, ['k1']);
  assert.equal(P.bonusGrant(g, 'pabc', 'video', 'k1'), g, 'второе подтверждение с тем же ключом');
  assert.equal(P.bonusGrant(g, 'pabc', 'video', 'k2'), g, 'доступ уже выдан: новое подтверждение не даёт второго');
  assert.equal(P.bonusGrant(b, 'pxyz', 'video', 'k1'), b, 'подтверждение чужого предложения');
  assert.equal(P.bonusGrant(b, 'pabc', 'ad', 'k1'), b, 'неизвестный источник');
  /* ключ, уже израсходованный прошлым предложением, новое не открывает */
  const next = P.bonusOffer(P.bonusDone(P.bonusStart(g, 'pabc', D), 'pabc'), 'pnew', P.shiftDay(D, 1));
  assert.equal(next.st, 'offered'); assert.equal(P.bonusGrant(next, 'pnew', 'video', 'k1'), next);
  assert.equal(P.bonusGrant(next, 'pnew', 'video', 'k9').st, 'granted');
});

test('MON-05: выданный и начатый бонус переживают чтение записи и смену даты; пока он не сыгран, нового предложения нет', () => {
  const g = P.bonusGrant(offered(), 'pabc', 'video', 'k1'), s = P.bonusStart(g, 'pabc', D);
  for (const b of [g, s]) {
    assert.deepEqual(P.readBonus(JSON.parse(JSON.stringify(b))), b);
    assert.ok(P.bonusOpen(b));
    for (const d of [D, P.shiftDay(D, 1), P.shiftDay(D, 30)]) { assert.equal(P.bonusCan(b, {date: d, won: true, on: true}), false, d); assert.equal(P.bonusOffer(b, 'pnew', d), b, d); }
  }
  assert.equal(P.bonusCan(P.bonusDone(s, 'pabc'), {date: P.shiftDay(D, 1), won: true, on: true}), true);
});

test('5Б: вариант «видео» не выпадает жребием и включается только адресом; страница без флага не называет видео', () => {
  const def = {ver: 1, on: true, arms: {a: 1, b: 1, v: 0}, off: 'a'}, st = P.newExps({});
  for (let i = 0; i < 400; i++) assert.notEqual(P.expAssign(st, 'bonus', def, {r: i / 400, date: D}).v, 'v');
  assert.equal(P.expAssign(st, 'bonus', def, {r: .99999, date: D}).v, 'b');
  assert.equal(P.expAssign(st, 'bonus', def, {r: 0, date: D, force: 'v'}).v, 'v');
  assert.match(page, /bonus: \{ ver: 1, on: false, arms: \{ a: 1, b: 1, v: 0 \}, off: 'a' \}/);
  /* поставщика нет, пока адрес не подключил стенд */
  assert.match(page, /if \(!\/\^\(test\|twice\)\$\/\.test\(kind\)\) return null;/);
  assert.equal(P.readOffers(JSON.parse(readFileSync(new URL('../offers.json', import.meta.url), 'utf8'))).video, false);
});

/* ───── DY-09: семь силуэтов заказа ───── */
const week = from => Array.from({length: 7}, (_, i) => P.shiftDay(from, i));

test('DY-09: семь фиксированных силуэтов на 12 пар, все в габарите «Ступеней», у каждого контрольный проход', () => {
  assert.equal(P.ORD_SILS.length, 7);
  assert.equal(new Set(P.ORD_SILS.map(q => q.name)).size, 7); assert.equal(new Set(P.ORD_SILS.map(q => q.en)).size, 7);
  const steps = P.bounds(P.parse(P.SILHOUETTES[1].base));
  assert.equal(new Set(P.ORD_SILS.map(q => JSON.stringify(P.parse(q.base)))).size, 7, 'две одинаковые формы');
  P.ORD_SILS.forEach((q, k) => {
    const pos = P.parse(q.base), b = P.bounds(pos);
    assert.equal(pos.length, 24, q.name); assert.deepEqual(P.check(pos, 'base'), [], q.name);
    assert.ok(b.w <= steps.w + 1e-9 && b.h <= steps.h + 1e-9 && Math.max(...pos.map(p => p.z)) <= 2, q.name + ': больше «Ступеней»');
    /* контрольный проход: раздача формы собирается записанным порядком пар и решателем */
    for (let i = 0; i < 12; i++) {
      const d = P.deal(pos, 6, P.hashStr('dy09:' + k + ':' + i), 'base'); assert.ok(d, q.name + ' ' + i);
      const end = P.run(P.start(d), d.solution.map(([a, b]) => ({t: 'pair', a, b}))); assert.ok(end && P.cleared(end), q.name + ': записанный проход');
      assert.equal(P.solve(P.start(d), NODES).status, 'solved', q.name);
    }
  });
});

test('DY-09: форма по дню недели UTC; имя раздачи несёт форму и версию генератора; за неделю семь разных форм', () => {
  for (const from of ['2026-12-28', '2027-03-01', '2028-02-28']) {
    const w = week(from).map(d => P.orderDeal(d));
    assert.equal(new Set(w.map(o => o.sil)).size, 7, from);
    w.forEach((o, i) => {
      const d = P.shiftDay(from, i), wd = new Date(d + 'T00:00:00Z').getUTCDay(), sil = wd === 2 ? 1 : P.ORD_SIL0 + wd;
      assert.equal(o.sil, sil, d); assert.equal(P.orderSil(d), sil, d);
      assert.match(o.deck, new RegExp('^order:' + P.GEN + ':' + (wd === 2 ? 1 : 2) + ':s' + sil + ':r' + P.RULES_V + ':' + d + '(:\\d+|:spare(:1)?)?$'), d);
      assert.equal(o.deal.tiles.length, 24, d); assert.equal(new Set(o.deal.tiles.map(t => t.face)).size, 6, d);
      const want = wd === 2 ? P.parse(P.SILHOUETTES[1].base) : P.parse(P.ORD_SILS[wd].base);
      assert.deepEqual(o.deal.tiles.map(t => [t.x, t.y, t.z]), want.map(p => [p.x, p.y, p.z]), d);
      assert.equal(P.solve(P.start(o.deal), NODES).status, 'solved', d);
      assert.deepEqual(P.orderDeal(d), o, 'раздача даты не постоянна: ' + d);
      /* награда та же: первая победа даты даёт участок рамы */
      assert.equal(P.orderWin(P.readOrders(null), {id: 'p' + i, date: d, p: 100, on: d}).o.parts.frame.length, 1, d);
    });
  }
  assert.equal(P.orderSilOf(1).name, 'Ступени'); assert.equal(P.orderSilOf(P.ORD_SIL0 + 1).name, P.ORD_SILS[1].name); assert.equal(P.orderSilOf(999).name, 'Ступени');
});

test('DY-09: заказы до даты перехода и всех вторников — те же, что в выложенной сборке; запись начатой партии на прежней форме читается', () => {
  const fix = JSON.parse(readFileSync(new URL('./fixtures/orders-4a67970.json', import.meta.url), 'utf8'));
  for (const [d, q] of Object.entries(fix)) { const o = P.orderDeal(d); assert.equal(o.deck, q.deck, d); assert.equal(o.sil, 1, d); }
  for (const d of ['2026-12-20', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']) { const o = P.orderDeal(d); assert.match(o.deck, /^order:1:1:s1:/, d); assert.equal(o.sil, 1, d); }
  assert.ok(P.ORD_FROM > '2026-12-25', 'дата перехода уже прошла на день сборки');
  assert.equal(new Date(P.ORD_FROM + 'T00:00:00Z').getUTCDay(), 1, 'переход не с понедельника');
  /* бонусный расклад формы не менял */
  for (const d of week('2026-12-28')) assert.match(P.bonusDeal(d).deck, /^bonus:1:1:s1:/, d);
  /* партия новой формы сохраняется и читается обратно */
  const d = '2026-12-30', o = P.orderDeal(d), st = P.start(o.deal), m = P.pairs(st)[0], rec = P.packGame({mode: 'day', id: 'pz', deck: o.deck, sil: o.sil, date: d, m: 0, ov: 1}, P.pair(st, m[0], m[1]));
  const back = P.restoreGame(JSON.parse(JSON.stringify(rec)));
  assert.ok(back && back.c.sil === o.sil && back.state.tiles.length === 24 && P.moves(back.state).length === 1);
});

/* ───── TM-07: имя игрока ───── */
test('TM-07: имя — два слова из списков и число; свободного ввода нет, запрещённого слова в списках нет', () => {
  for (const L of ['ru', 'en']) { assert.equal(P.NAMES[L].a.length, 12); assert.equal(P.NAMES[L].n.length, 12); assert.equal(new Set([...P.NAMES[L].a, ...P.NAMES[L].n]).size, 24); }
  assert.ok(!/израз/i.test(JSON.stringify(P.NAMES)));
  assert.equal(P.nameText([0, 0, 27]), 'Зоркий Гончар 27'); assert.equal(P.nameText([0, 0, 27], 'en'), 'Keen Potter 27');
  for (const bad of [null, 'Вася', [0, 0], [0, 0, 0], [0, 0, 100], [12, 0, 5], [0, -1, 5], [0, 0, 1.5], ['0', 0, 5], {0: 1}]) assert.equal(P.readName(bad), null, JSON.stringify(bad));
  /* имя по умолчанию постоянно для устройства и в прогресс не пишется */
  const pr = P.newProgress(); assert.deepEqual(P.nameOf(pr, 'u1'), P.nameOf(pr, 'u1')); assert.ok(P.readName(P.nameOf(pr, 'u1'))); assert.equal('name' in P.readProgress(pr), false);
  assert.ok(new Set(Array.from({length: 200}, (_, i) => String(P.nameOf(pr, 'u' + i)))).size > 150, 'имена по умолчанию почти не различаются');
  /* перебор обходит все варианты и возвращается */
  let v = [3, 4, 27]; const ks = new Set(); for (let i = 0; i < 99; i++) { v = P.nameStep(v, 'k'); ks.add(v[2]); assert.ok(P.readName(v)); } assert.equal(ks.size, 99); assert.deepEqual(v, [3, 4, 27]);
  for (const part of ['a', 'n']) { let w = [3, 4, 27]; const seen = new Set(); for (let i = 0; i < 12; i++) { w = P.nameStep(w, part); seen.add(String(w)); } assert.equal(seen.size, 12); assert.deepEqual(w, [3, 4, 27]); }
  assert.deepEqual(P.nameStep([3, 4, 27], 'x'), [3, 4, 27]);
  const named = P.setName(pr, [1, 2, 3]); assert.deepEqual(named.name, [1, 2, 3]); assert.equal(P.setName(named, [1, 2, 3]), named); assert.equal(P.setName(pr, 'Вася'), pr);
});

test('TM-07, WS-09: имя и украшения переживают чтение записи и перенос прогресса; мусор отбрасывается', () => {
  const pr = {...P.passUpTo(P.newProgress(), 4), name: [5, 6, 77], items: ['star20', 'star20', 'чужой', 'star50']}, back = P.readProgress(JSON.parse(JSON.stringify(pr)));
  assert.deepEqual(back.name, [5, 6, 77]); assert.deepEqual(back.items, ['star20', 'star50']);
  const junk = P.readProgress({...pr, name: 'Вася <b>', items: 'все'}); assert.equal('name' in junk, false); assert.equal('items' in junk, false);
  const side = pr => ({pr, main: null, panno: null, orders: P.newOrders(), set: {}}), line = P.exportPack(side(back), '2026-12-25'), got = P.exportRead(line);
  assert.ok(got.ok); assert.deepEqual(got.data.pr.name, [5, 6, 77]); assert.deepEqual(got.data.pr.items, ['star20', 'star50']);
  const clean = side(P.newProgress()), m = P.importApply(clean, got.data);
  assert.deepEqual(m.pr.name, [5, 6, 77]); assert.deepEqual(m.pr.items, ['star20', 'star50']);
  /* своё имя главнее чужого, предметы объединяются */
  const mine = side({...P.passUpTo(P.newProgress(), 3), name: [1, 1, 1], items: ['star90']}), mm = P.importApply(mine, got.data);
  assert.deepEqual(mm.pr.name, [1, 1, 1]); assert.deepEqual([...mm.pr.items].sort(), ['star20', 'star50', 'star90']);
  /* строка переноса игрока без имени и предметов не изменилась: новых полей в ней нет */
  assert.ok(!/"name"|"items"/.test(JSON.stringify(P.exportRead(P.exportPack(clean, '2026-12-25')).data.pr)));
});

/* ───── WS-09: украшения за звёзды кампании ───── */
const withStars = n => { const best = {}; for (let i = 1; n > 0; i++) { const s = Math.min(3, n); best[i] = {p: 100, s, t: 60, d: '2026-12-01', h: 0}; n -= s; } return {...P.newProgress(), best}; };

test('WS-09: пороги 20, 50, 90 и 140 звёзд; пропущенные выдаются все разом и по одному разу; считаются только звёзды кампании', () => {
  assert.deepEqual(P.STAR_ITEMS, [[20, 'star20'], [50, 'star50'], [90, 'star90'], [140, 'star140']]);
  assert.deepEqual(P.starGrant(withStars(19)).fresh, []); assert.equal(P.starGrant(withStars(19)).pr.items, undefined);
  const a = P.starGrant(withStars(20)); assert.deepEqual(a.fresh, ['star20']); assert.deepEqual(a.pr.items, ['star20']);
  assert.deepEqual(P.starGrant(a.pr).fresh, [], 'повторная выдача'); assert.equal(P.starGrant(a.pr).pr, a.pr);
  /* сразу через несколько порогов */
  const b = P.starGrant(withStars(95)); assert.deepEqual(b.fresh, ['star20', 'star50', 'star90']);
  const c = P.starGrant({...withStars(150), items: ['star50']}); assert.deepEqual(c.fresh, ['star20', 'star90', 'star140']); assert.deepEqual([...c.pr.items].sort(), ['star140', 'star20', 'star50', 'star90']);
  assert.deepEqual(P.starGrant(c.pr).fresh, []);
  /* выданное не отбирается, если звёзд стало меньше (другая запись после переноса) */
  assert.deepEqual(P.starGrant({...withStars(5), items: ['star20']}).pr.items, ['star20']);
  /* свободные расклады после кампании в счёт не идут */
  const free = {...P.newProgress(), best: Object.fromEntries(Array.from({length: 10}, (_, i) => [P.LAST + 1 + i, {p: 100, s: 3, t: 60, d: '2026-12-01', h: 0}]))};
  assert.equal(P.campStars(free), 0); assert.deepEqual(P.starGrant(free).fresh, []);
  assert.equal(P.campStars(withStars(95)), 95);
  /* перенос прогресса выдаёт пороги объединённой записи сразу: после него при запуске выдавать нечего и события нет */
  const side = pr => ({pr, main: null, panno: null, orders: P.newOrders(), set: {}}), m = P.importApply(side(P.newProgress()), side(withStars(60)));
  assert.deepEqual(m.pr.items, ['star20', 'star50']); assert.deepEqual(P.starGrant(m.pr).fresh, []);
});

/* ───── WS-10: стол ───── */
test('WS-10: стол выбирается только из открытых; выбор переживает чтение записи; без выбора стоит последний заработанный', () => {
  const p0 = P.newProgress(), p10 = P.passUpTo(P.newProgress(), 11);
  assert.deepEqual(P.gifts(p0).tables, ['plank']); assert.deepEqual(P.gifts(p10).tables, ['plank', 'oak']); assert.equal(P.tableOf(p10), 'oak');
  assert.equal(P.setTable(p0, 'oak'), p0, 'закрытый стол'); assert.equal(P.setTable(p10, 'gzhel'), p10);
  const q = P.setTable(p10, 'plank'); assert.equal(P.tableOf(q), 'plank'); assert.equal(P.tableOf(P.readProgress(JSON.parse(JSON.stringify(q)))), 'plank');
  assert.equal(P.setTable(q, 'plank'), q); assert.equal(P.tableOf(P.setTable(q, 'auto')), 'oak');
  assert.deepEqual(P.TABLES(), ['plank', 'oak', 'gzhel', 'khokhloma', 'gorodets']);
  /* страница берёт в выбор только столы, у которых есть рисунок: новый появится сам вместе со спрайтом */
  assert.match(page, /const tablesOpen = pr => \{ const all = P\.TABLES\(\); return P\.gifts\(pr\)\.tables\.filter\(id => !!WS\.BOX\['table-' \+ all\.indexOf\(id\)\]\); \};/);
});

/* ───── TM-10: время по настройке ───── */
test('TM-10: видимость времени — только показ: счёт считается из времени партии и настройку не получает', () => {
  const sc = P.score.toString(); assert.ok(!/showTime|tiles-time/.test(sc));
  assert.ok(!/showTime/.test(page.slice(page.indexOf('/*<pure>*/'), page.indexOf('/*</pure>*/'))), 'правила знают о настройке показа времени');
  /* настройка есть в «Настройках» и пишется отдельным ключом */
  assert.match(page, /B\(t\(showTime \? 'timeOn' : 'timeOff'\), 'time', ` aria-pressed="\$\{showTime\}"`\)/);
});

/* ───── WS-08…WS-10: сцена из трёх стен ───── */
const WS = (() => { const m = page.match(/\/\*<ws>\*\/([\s\S]*?)\/\*<\/ws>\*\//); assert.ok(m, 'нет блока ws'); return new Function(m[1] + ';return WS')(); })();
const upTo = (n, x = {}) => WS.stateOf(k => k <= n, 0, 0, 0, {seals: 0, ...x});
const seen = (st, wall) => WS.svg(st, {uid: 't', wall, panno: '', pannos: ['', '', ''], rank: 'Мастер', seal: '<use href="#seal"/>'});

test('WS-08: каждый из 28 шагов приложения Д виден в сцене на своей стене и остаётся до №60', () => {
  assert.equal(P.WS_STAGE, 6); assert.equal(P.WS_STEPS.length, 28); assert.equal(P.WS_STEPS.filter(q => q.st > P.WS_STAGE).length, 0);
  const end = upTo(60, {seals: 11, table: 4});
  for (const q of P.WS_STEPS) {
    const wall = WS.WALL_AT[q.n] || 0, was = upTo(q.n - 1), now = upTo(q.n);
    assert.ok(WS.walls(now).includes(wall), `${q.id}: стены ${wall} ещё нет`);
    assert.notEqual(seen(now, wall), seen(was, wall), `${q.id} (№${q.n}): сцена стены ${wall} не изменилась`);
    /* шаг добавляет рисунок или слой: новые файлы шага остаются в итоговой сцене (кроме сменяемых ярусов печи, окна, двери, рам и стола) */
    const add = WS.files(now, wall).filter(f => !WS.files(was, wall).includes(f)), keep = add.filter(f => !/^(stove|window|win2|door|frame|room|shelf|table)(-\d)?$/.test(f));
    for (const f of keep) assert.ok(WS.files(end, wall).includes(f), `${q.id}: ${f} пропал к №60`);
    /* остальные стены шаг не трогает — кроме лампы (свет), побелки и бордюра: они общие для комнаты */
    for (const w of WS.walls(was)) if (w !== wall) assert.equal(seen(now, w) !== seen(was, w), ['lamp', 'walls', 'border'].includes(q.id), `${q.id}: стена ${w}`);
  }
  /* сцена № 60 и сцена с ещё 12 пройденными раскладами одинаковы: за №60 шагов нет */
  for (const w of [0, 1, 2]) assert.equal(seen(upTo(72), w), seen(upTo(60), w));
});
test('WS-08: «У двери» есть всегда, «Горница» открывается с рамой «Гжель» (№11); панно глав 2–4 висят в своих рамах на стене 2', () => {
  assert.deepEqual(WS.walls(upTo(0)), [0, 1]); assert.deepEqual(WS.walls(upTo(10)), [0, 1]); assert.deepEqual(WS.walls(upTo(11)), [0, 1, 2]);
  assert.deepEqual(WS.WALLS, ['Мастерская', 'У двери', 'Горница']);
  assert.deepEqual([10, 11, 25, 26, 40, 41].map(n => upTo(n).fr.map(Number).join('')), ['000', '100', '100', '110', '110', '111']);
  const at = n => WS.svg(upTo(n), {uid: 't', wall: 2, pannos: ['<g id="p2"/>', '<g id="p3"/>', '<g id="p4"/>']});
  assert.ok(at(11).includes('id="p2"') && !at(11).includes('id="p3"') && !at(11).includes('id="p4"'));
  assert.ok(at(26).includes('id="p3"') && !at(26).includes('id="p4"')); assert.ok(at(41).includes('id="p4"'));
  /* рама стены 0 — всегда панно главы 1: её содержимое от пройденных глав не зависит */
  const w0 = n => WS.svg(upTo(n), {uid: 't', wall: 0, panno: '<g id="p1"/>', rows: 2}); assert.ok(w0(3).includes('id="p1"') && w0(60).includes('id="p1"'));
  assert.ok(!WS.svg(upTo(60), {uid: 't', wall: 1, panno: '<g id="p1"/>', pannos: ['<g id="p2"/>']}).match(/id="p[12]"/), 'панно попало на стену «У двери»');
});
test('WS-08: печати на раме — обычные победы на трудных номерах; лёгкая победа печати не даёт', () => {
  assert.deepEqual(WS.SEAL_AT, [10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60]);
  for (const n of WS.SEAL_AT) assert.ok(P.mapLevel(n, 3).hard, `№${n} не трудный`);
  const n0 = (seen(upTo(60, {seals: 0}), 0).match(/<use /g) || []).length;
  for (const k of [1, 5, 6, 11]) assert.equal((seen(upTo(60, {seals: k}), 0).match(/<use /g) || []).length - n0, k, 'печатей в сцене: ' + k);
  assert.equal(upTo(60, {seals: 99}).seals, 11); assert.equal(upTo(60).seals, 0);
  for (const w of [1, 2]) assert.equal(seen(upTo(60, {seals: 11}), w), seen(upTo(60), w), 'печати изменили стену ' + w);
  /* страница считает печати по prog.hard, куда лёгкая победа не попадает */
  assert.match(page, /seals: WS\.SEAL_AT\.filter\(n => pr\.hard\[n\]/);
  assert.match(page, /seal = P\.isHard\(cur\) && !cur\.easy && !prog\.hard\[n\]/); assert.match(page, /if \(seal\) prog = \{ \.\.\.prog, hard: \{ \.\.\.prog\.hard, \[n\]: today\(\) \}/);
});
test('WS-07, WS-10: столы глав 2–4 — «Гжель», «Хохлома», «Городец»; подаренный стол ставится сам, прежний выбор возвращается в выборе стола', () => {
  assert.deepEqual(P.TABLES(), ['plank', 'oak', 'gzhel', 'khokhloma', 'gorodets']);
  for (let i = 0; i < 5; i++) { const st = upTo([0, 10, 25, 40, 60][i], {table: i}); assert.equal(st.table, i); assert.ok(WS.files(st, 0).includes('table-' + i)); }
  assert.equal(upTo(10, {table: 4}).table, 1, 'стол не из заработанных');
  const best = n => Object.fromEntries(Array.from({length: n}, (_, i) => [i + 1, {p: 100, s: 1, t: 60, d: D, h: 0}]));
  const was = {...P.newProgress(), best: best(24), table: 'plank'}, now = {...was, best: best(25)};
  assert.equal(P.tableOf(was), 'plank'); assert.equal(P.giftTable(was, now).table, 'auto'); assert.equal(P.tableOf(P.giftTable(was, now)), 'gzhel');
  const same = {...was, best: best(24)}; assert.equal(P.giftTable(was, same), same, 'без нового подарка выбор не трогается');
  const auto = {...now, table: 'auto'}; assert.equal(P.giftTable({...was, table: 'auto'}, auto), auto);
  assert.equal(P.setTable(P.giftTable(was, now), 'plank').table, 'plank', 'вернуть прежний стол нельзя');
  for (const [k, re] of [['ru', /Гжель[\s\S]*Хохлома[\s\S]*Городец/], ['en', /Gzhel[\s\S]*Khokhloma[\s\S]*Gorodets/]]) assert.match(page, re, k);
});
test('WS-09: украшения за звёзды стоят в сцене на своих стенах; звание на табличке экранируется', () => {
  assert.deepEqual(Object.keys(WS.DECOR), P.STAR_ITEMS.map(q => q[1]));
  for (const [id, f] of Object.entries(WS.DECOR)) {
    const wall = WS.WALL[f]; assert.ok(wall === 1 || wall === 2, id);
    const off = upTo(60), on = upTo(60, {decor: [id]});
    assert.ok(WS.files(on, wall).includes(f) && !WS.files(off, wall).includes(f), id); assert.notEqual(seen(on, wall), seen(off, wall));
    for (const w of [0, 1, 2]) if (w !== wall) assert.equal(seen(on, w), seen(off, w), id + ': изменилась стена ' + w);
  }
  assert.equal(seen(upTo(60, {decor: ['нет', 'star20', 'star20']}), 1), seen(upTo(60, {decor: ['star20']}), 1));
  const s = WS.svg(upTo(60), {uid: 't', wall: 1, rank: '<b>"A&B"'});
  assert.ok(s.includes('&lt;b&gt;&quot;A&amp;B&quot;') && !s.includes('<b>"A&B"'), 'звание вставлено без экранирования');
  assert.ok(!WS.svg(upTo(60), {uid: 't', wall: 0, rank: 'Мастер'}).includes('Мастер'), 'звание попало на стену 0');
});
test('WS-06, WS-11: сцена называет только существующие файлы ws/; каждая стена грузит только свои', () => {
  const have = new Set(readdirSync(new URL('../ws/', import.meta.url)).filter(f => f.endsWith('.webp')).map(f => f.slice(0, -5))), used = new Set();
  for (let n = 0; n <= 60; n++) for (const x of [{}, {table: 4, seals: 11, decor: Object.keys(WS.DECOR)}]) for (const [c, gold, orn] of [[0, 0, 0], [1, 2, 0], [2, 3, 1], [0, 3, 2]]) {
    const st = WS.stateOf(k => k <= n, c, gold, orn, x);
    for (const w of [0, 1, 2]) { const l = WS.files(st, w); assert.equal(new Set(l).size, l.length); for (const f of l) { assert.ok(have.has(f), `№${n}, стена ${w}: нет файла ws/${f}.webp`); used.add(f); assert.ok(seen(st, w).includes(`ws/${f}.webp`), `${f} назван, но в сцене его нет`); } }
    const all = seen(st, 0) + seen(st, 1) + seen(st, 2); for (const m of all.matchAll(/ws\/([a-z0-9-]+)\.webp/g)) assert.ok(have.has(m[1]), 'в сцене файл, которого нет: ' + m[1]);
  }
  assert.deepEqual([...have].filter(f => !used.has(f)), [], 'лишние файлы в ws/');
  /* стена 0 не тянет рисунки двух других: первый вход в мастерскую грузит одну стену */
  const end = upTo(60, {decor: Object.keys(WS.DECOR)}), f0 = WS.files(end, 0), f1 = WS.files(end, 1), f2 = WS.files(end, 2);
  const own = f => !/^(room-\d|border|frame-0)$/.test(f);   /* побелка, бордюр и рама панно — общие */
  assert.ok(f1.filter(own).every(f => !f0.includes(f) && !f2.includes(f)) && f2.filter(own).every(f => !f0.includes(f)), 'стены делят рисунки');
});
test('WS-04: места активных предметов (WS.SPOT) лежат в сцене и на одной стене не пересекаются; рама и полка сдвигаются вместе с зонами', () => {
  const by = {}; for (const [id, [w, x, y, ww, hh]] of Object.entries(WS.SPOT)) { assert.ok(x >= 0 && y >= 0 && x + ww <= WS.S && y + hh <= WS.S && ww >= 100 && hh >= 100, id); (by[w] = by[w] || []).push([id, x, y, ww, hh]); }
  assert.deepEqual(Object.keys(by), ['0', '1', '2']);
  for (const l of Object.values(by)) for (const a of l) for (const b of l) if (a[0] < b[0]) assert.ok(a[1] + a[3] <= b[1] || b[1] + b[3] <= a[1] || a[2] + a[4] <= b[2] || b[2] + b[4] <= a[2], a[0] + ' и ' + b[0] + ' пересекаются');
  for (const k of [0, 5, 6, 11]) { const L = WS.lift(upTo(60, {seals: k}), 2); assert.ok(L.up >= 0 && L.down >= 0 && WS.SPOT.panno[2] - L.up >= 0, 'сдвиг при печатях ' + k); }
  assert.match(page, /spot\('panno', '(orn|awards)'[^\n]*-L\.up/); assert.match(page, /spot\('shelf', 'awards'[^\n]*L\.down/);
});
test('приложение Д, №60: экран «Мастерская восстановлена» — один раз; прошедший №60 до этой графики его не видит', () => {
  const best = n => Object.fromEntries(Array.from({length: n}, (_, i) => [i + 1, {p: 100, s: 1, t: 60, d: D, h: 0}]));
  let pr = {...P.newProgress(), best: best(59)}; assert.equal(P.finDue(pr), false);
  pr = {...pr, best: best(60)}; assert.equal(P.finDue(pr), true);
  const shown = P.seeFin(pr); assert.equal(P.finDue(shown), false); assert.equal(P.seeFin(shown), shown);
  assert.equal(P.finDue(P.readProgress(JSON.parse(JSON.stringify(shown)))), false, 'отметка не пережила чтение записи');
  /* игрок прежней сборки (графика этапа 2) с пройденным №60: догоняющий шаг ставит отметку, цепочки и экрана нет */
  const old = P.wsCatch({...pr, seen: {ws: [], ch: [], st: 2}}); assert.equal(P.finDue(old), false); assert.deepEqual(P.wsFresh(old).map(q => q.id), ['frame', 'lamp', 'walls', 'shelf', 'stove1']);
  const mid = P.wsCatch({...P.newProgress(), best: best(30), seen: {ws: [], ch: [], st: 2}}); assert.equal(mid.seen.fin, undefined); assert.equal(P.finDue({...mid, best: best(60)}), true);
  /* перенос записи версии 2 с пройденным №60 */
  assert.equal(P.finDue(P.migrateProgress({v: 2, hard: {}, best: best(60)}, {lvl: 61})), false);
});
test('тексты шагов мастерской: у всех 28 шагов есть подпись на обоих языках, запрещённого слова нет; шаг №11 называет раму в горнице', () => {
  for (const lang of ['ru', 'en']) for (const q of P.WS_STEPS) { const s = P.say(lang, 'wsStep', {step: q.id}); assert.ok(s && s.length > 5, lang + ' ' + q.id); assert.doesNotMatch(s, /израз/i); }
  assert.match(P.say('ru', 'wsStep', {step: 'cloth'}), /горниц/i); assert.match(P.say('en', 'wsStep', {step: 'cloth'}), /parlour/i);
  /* стена, на которой шаг показан, названа в подписи: «у двери» и «в горнице» */
  for (const q of P.WS_STEPS) { const w = WS.WALL_AT[q.n] || 0, s = P.say('ru', 'wsStep', {step: q.id}); if (w === 1) assert.match(s, /двер/i, q.id); if (w === 2) assert.match(s, /горниц/i, q.id); }
});

test('WS-08: «Дом» показывает стену целиком в любом окне — сцена квадратная, вид не режется; каждый предмет вместе с полем под тень лежит в сцене не меньше чем на 85 %', () => {
  let n = 0;
  for (let w = 320; w <= 1920; w += 20) for (let h = 280; h <= 1200; h += 20) for (const extra of [0, 20, 46]) {
    const B = P.homeBox(w, h, extra); n++;
    assert.equal(B.view, '0 0 768 768', `${w}×${h}+${extra}: вид ${B.view}`);
    assert.equal(B.sw, B.sh, `${w}×${h}+${extra}: сцена ${B.sw}×${B.sh}`);
    assert.ok(B.sw >= P.HOME.minH && B.sw <= P.HOME.maxW, `${w}×${h}+${extra}: сторона ${B.sw}`);
  }
  assert.ok(n > 8000);
  /* телефон боком и низкие вертикальные окна: стена по высоте свободного места */
  assert.equal(P.homeBox(844, 390).sw, 366); assert.equal(P.homeBox(740, 360).sw, 336); assert.equal(P.homeBox(1280, 800).sw, 776); assert.equal(P.homeBox(1920, 1080).sw, 960); assert.equal(P.homeBox(320, 568).sw, 276);
  const S = WS.S;
  for (const [name, [x, y, w, h]] of Object.entries(WS.BOX)) {
    const part = Math.max(0, Math.min(x + w, S) - Math.max(x, 0)) * Math.max(0, Math.min(y + h, S) - Math.max(y, 0)) / (w * h);
    assert.ok(part >= .85, `${name}: в сцене ${Math.round(part * 100)} %`);
  }
});

test('WS-06: сообщение об отказе иллюстраций после последнего автоповтора не обещает новой попытки, на обоих языках', () => {
  const ru = page.match(/wsBaseEnd: '([^']+)'/g) || [];
  assert.equal(ru.length, 2); assert.ok(ru.every(s => !/попробует ещё раз|will try again/.test(s)));
  assert.match(page, /const wsDone = \(\) => wsTries >= 3 && !wsTimer;/); assert.match(page, /t\(wsDone\(\) \? 'wsBaseEnd' : 'wsBase'\)/);
});
