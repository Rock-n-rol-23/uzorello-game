/* Этап 5 ТЗ 3.2 (часть без площадки): ещё один расклад после заказа (5А), запись предложений и выключатели (MON-01, MON-02, MON-05, MON-09) */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PURE as P} from './pure.mjs';
import {NODES} from '../tools/wv-lib.mjs';

const D = '2026-12-24', days = (from, n) => Array.from({length: n}, (_, i) => P.shiftDay(from, i));
const two = () => P.bonusDay(P.bonusDay(P.newBonus(), '2026-12-23'), D);

test('MON-01: бонусная раздача — отдельные 12 пар на два места полки, решаемая, не повторяет заказ даты и вчерашний бонус', () => {
  let prev = null;
  for (const d of [...days('2026-12-20', 40), '2028-02-29', '2027-01-01', '1999-12-31']) {
    const b = P.bonusDeal(d), o = P.orderDeal(d);
    assert.equal(b.deal.tiles.length, 24, d);
    assert.equal(new Set(b.deal.tiles.map(t => t.face)).size, 6, d);
    assert.match(b.deck, new RegExp('^bonus:' + P.GEN + ':\\d+:s\\d+:r' + P.RULES_V + ':' + d));
    assert.notEqual(P.scheme(b.deal), P.scheme(o.deal), 'та же схема, что у заказа: ' + d);
    if (prev && P.shiftDay(d, -1) === prev.d) assert.notEqual(P.scheme(b.deal), prev.s, 'схема вчерашнего бонуса: ' + d);
    prev = {d, s: P.scheme(b.deal)};
    assert.equal(P.solve(P.start(b.deal), NODES).status, 'solved', d);
    assert.deepEqual(P.bonusDeal(d), b, 'раздача даты не постоянна');
  }
  assert.equal(P.bonusDeal('мусор'), null);
});
test('MON-01: заказ даты от появления бонуса не изменился', () => {
  const fix = JSON.parse(readFileSync(new URL('./fixtures/orders-4a67970.json', import.meta.url), 'utf8'));
  for (const [d, q] of Object.entries(fix)) { const o = P.orderDeal(d); assert.equal(o.deck, q.deck, d); assert.equal(o.deal.tiles.map(t => t.face + ':' + t.x + ':' + t.y + ':' + t.z).join(), q.tiles, d); }
});
test('§14.3: предложение — после заказа, со второго дня с ходом, одно в дату, только включённое', () => {
  const on = {date: D, won: true, on: true};
  assert.equal(P.bonusCan(P.newBonus(), on), false, 'без единого дня с ходом');
  assert.equal(P.bonusCan(P.bonusDay(P.newBonus(), D), on), false, 'в первый день с ходом');
  assert.equal(P.bonusCan(two(), on), true);
  assert.equal(P.bonusCan(two(), {...on, won: false}), false, 'заказ не выполнен');
  assert.equal(P.bonusCan(two(), {...on, on: false}), false, 'предложение выключено');
  const b = P.bonusOffer(two(), 'p1', D);
  assert.equal(b.st, 'offered'); assert.equal(b.id, 'p1'); assert.equal(b.shown, D);
  assert.equal(P.bonusCan(b, on), false, 'второе предложение в ту же дату');
  assert.equal(P.bonusOffer(b, 'p2', D), b, 'второе предложение в ту же дату создано');
  assert.equal(P.bonusLive(b, D), true); assert.equal(P.bonusLive(b, P.shiftDay(D, 1)), false, 'вчерашнее предложение действует');
  assert.equal(P.bonusCan(b, {...on, date: P.shiftDay(D, 1)}), true, 'назавтра нового предложения нет');
  /* третий день с ходом в запись не идёт: хранятся первые два */
  assert.deepEqual(P.bonusDay(two(), '2026-12-30').days, ['2026-12-23', D]);
  assert.equal(P.bonusDay(two(), D).days.length, 2);
});
test('MON-02, MON-04: один номер на показ, выдачу и запуск; доступ выдаётся один раз', () => {
  const b = P.bonusOffer(two(), 'p1', D);
  assert.equal(P.bonusGrant(b, 'другой', 'free'), b, 'доступ по чужому номеру');
  assert.equal(P.bonusGrant(b, 'p1', 'gift'), b, 'неизвестный источник');
  const g = P.bonusGrant(b, 'p1', 'free');
  assert.equal(g.st, 'granted'); assert.equal(g.src, 'free');
  assert.equal(P.bonusGrant(g, 'p1', 'free'), g, 'второе подтверждение дало второй доступ');
  assert.equal(P.bonusStart(g, 'другой', D), g);
  const s = P.bonusStart(g, 'p1', D);
  assert.equal(s.st, 'started'); assert.equal(s.date, D);
  assert.equal(P.bonusStart(s, 'p1', D), s);
  const f = P.bonusDone(s, 'p1');
  assert.equal(f.st, 'done'); assert.equal(f.n, 1);
  assert.equal(P.bonusDone(f, 'p1'), f, 'сыгранный бонус засчитан дважды');
  /* подтверждение с тем же ключом после нового предложения доступа не даёт */
  const again = P.bonusOffer(f, 'p2', P.shiftDay(D, 1));
  assert.equal(again.st, 'offered');
  assert.equal(P.bonusGrant(again, 'p2', 'video', 'p1'), again, 'старый ключ подтверждения выдал доступ');
  assert.equal(P.bonusGrant(again, 'p2', 'video', 'k2').st, 'granted');
});
test('MON-05: пока бонус не сыгран, нового предложения нет — и на другую дату тоже', () => {
  const g = P.bonusGrant(P.bonusOffer(two(), 'p1', D), 'p1', 'free'), s = P.bonusStart(g, 'p1', D), later = {date: P.shiftDay(D, 3), won: true, on: true};
  for (const b of [g, s]) { assert.equal(P.bonusOpen(b), true); assert.equal(P.bonusCan(b, later), false); assert.equal(P.bonusOffer(b, 'p2', later.date), b); }
  assert.equal(P.bonusCan(P.bonusDone(s, 'p1'), later), true);
});
test('MON-09: запись читается терпимо; испорченная останавливает новые предложения до отметки разбора, выданное остаётся', () => {
  assert.deepEqual(P.readBonus(null), P.newBonus());
  for (const bad of [0, 'x', [], {v: 2}, {v: 1, st: 'granted'}, {v: 1, st: 'started', id: 'p1', date: 'нет'}, {v: 1, st: 'чужое', id: 'p1'}]) assert.equal(P.readBonus(bad).halt, 1, JSON.stringify(bad));
  const s = P.bonusStart(P.bonusGrant(P.bonusOffer(two(), 'p1', D), 'p1', 'free'), 'p1', D);
  assert.deepEqual(P.readBonus(JSON.parse(JSON.stringify(s))), s, 'запись не читается обратно');
  const h = P.bonusHalt(two());
  assert.equal(P.bonusCan(h, {date: D, won: true, on: true}), false);
  assert.equal(P.bonusOpen(P.bonusHalt(s)), true, 'остановка отняла начатый бонус');
  assert.equal(P.bonusClear(h, ''), h);
  const c = P.bonusClear(h, 'r1');
  assert.equal(c.halt, 0); assert.equal(c.clear, 'r1');
  assert.equal(P.bonusClear(P.bonusHalt(c), 'r1').halt, 1, 'та же отметка сняла остановку дважды');
  assert.equal(P.readBonus({...s, days: ['x', D, D, '2026-12-23', '2026-12-01'], n: -5, keys: 'x'}).days.length, 2);
});
test('MON-09: файл выключателей — включено только явное true; всё непрочитанное выключено', () => {
  const off = {bonus: false, video: false, clear: ''};
  for (const bad of [null, undefined, 0, 'да', [], {}, {v: 2, offers: {bonus: true}}, {v: 1}, {v: 1, offers: []}, {v: 1, offers: {bonus: 1, video: 'true'}}]) assert.deepEqual(P.readOffers(bad), off, JSON.stringify(bad));
  assert.deepEqual(P.readOffers({v: 1, offers: {bonus: true}}), {...off, bonus: true});
  assert.deepEqual(P.readOffers({v: 1, offers: {bonus: false, video: true}, clear: 'r2'}), {bonus: false, video: true, clear: 'r2'});
  assert.equal(P.readOffers({v: 1, offers: {}, clear: 'x'.repeat(41)}).clear, '');
  /* файл в репозитории: по умолчанию всё выключено */
  assert.deepEqual(P.readOffers(JSON.parse(readFileSync(new URL('../offers.json', import.meta.url), 'utf8'))), off);
});
test('запись партии: признак бонуса и номер предложения сохраняются, у заказа их нет', () => {
  const q = P.bonusDeal(D), st = P.start(q.deal), c = {mode: 'day', id: 'p9', deck: q.deck, sil: 1, date: D, m: 0, ov: 1, bn: 1, of: 'p1', ms: 0};
  const back = P.restoreGame(JSON.parse(JSON.stringify(P.packGame(c, st))));
  assert.equal(back.c.bn, 1); assert.equal(back.c.of, 'p1'); assert.equal(back.c.mode, 'day');
  const o = P.orderDeal(D), oc = {mode: 'day', id: 'p8', deck: o.deck, sil: 1, date: D, m: 0, ov: 1, ms: 0}, ob = P.restoreGame(JSON.parse(JSON.stringify(P.packGame(oc, P.start(o.deal)))));
  assert.equal(ob.c.bn, undefined); assert.equal(ob.c.of, undefined);
  assert.equal(P.restoreGame({...JSON.parse(JSON.stringify(P.packGame(c, st))), of: 5}).c.bn, undefined, 'бонус без номера предложения принят');
});
test('MON-09: сборка для сайта кладёт рядом со страницей файл выключателей, и в нём всё выключено', async () => {
  const {execFileSync} = await import('node:child_process'), {mkdtempSync, rmSync, existsSync} = await import('node:fs'), {tmpdir} = await import('node:os'), {join} = await import('node:path'), {fileURLToPath} = await import('node:url');
  const dir = mkdtempSync(join(tmpdir(), 'tiles-dry-'));
  try {
    execFileSync('node', [fileURLToPath(new URL('../tools/deploy-pages.mjs', import.meta.url)), '--dry', dir], {stdio: 'ignore'});
    assert.ok(existsSync(join(dir, 'index.html')));
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'offers.json'), 'utf8')), {v: 1, offers: {bonus: false, video: false}, clear: ''});
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

/* Замечания итоговой приёмки сборки 4a67970 */
test('приёмка, п. 2: рекорд без отметок правил и «без возвратов» (их стёрла вкладка прежней сборки) читается без ложных отметок и не обрастает ими', () => {
  const strip = pr => ({...pr, best: Object.fromEntries(Object.entries(pr.best).map(([n, {v, nr, ...r}]) => [n, r]))});
  let pr = P.newProgress();
  const w = (n, o = {}) => ({mode: 'main', n, p: 500, stars: 3, rv: P.RULES_V, r: 0, s: 0, f: 0, h: 0, sec: 60, norm: 90, pairs: 24, most: 0, date: '2026-12-24', panno: 0, ...o});
  pr = P.recordWin(pr, w(1)).pr; pr = P.recordWin(pr, w(2, {r: 2})).pr;
  assert.equal(pr.best[1].nr, 1); assert.equal(pr.best[2].nr, 0); assert.equal(pr.best[1].v, P.RULES_V);
  /* прежняя вкладка переписала прогресс без v и nr */
  const old = P.readProgress(JSON.parse(JSON.stringify(strip(pr))));
  for (const n of [1, 2]) { assert.equal('v' in old.best[n], false, 'версия правил придумана'); assert.equal('nr' in old.best[n], false, '«без возвратов» придумано'); }
  assert.equal(old.best[1].p, 500); assert.equal(old.best[1].s, 3);
  /* победа с возвратами и без нового рекорда: о прежней победе по-прежнему ничего не известно */
  const a = P.recordWin(old, w(1, {p: 300, r: 3})).pr.best[1];
  assert.equal('nr' in a, false, 'рекорд неизвестных правил получил «только с возвратами»'); assert.equal('v' in a, false, 'рекорд неизвестных правил получил версию без нового рекорда');
  /* победа без возвратов — отметка честная; новый рекорд несёт версию правил */
  const c = P.recordWin(old, w(2, {p: 900, r: 0})).pr.best[2];
  assert.equal(c.nr, 1); assert.equal(c.v, P.RULES_V);
  /* первая победа с возвратами по-прежнему записывается как «только с возвратами» */
  assert.equal(P.recordWin(old, w(3, {r: 1})).pr.best[3].nr, 0);
  /* слияние с копией, где отметки целы, их возвращает и не выдумывает там, где их нет */
  const m = P.mergeProgress(old, pr), m2 = P.mergeProgress(old, old);
  assert.equal(m.best[1].nr, 1); assert.equal(m.best[2].nr, 0); assert.equal('nr' in m2.best[1], false); assert.equal('v' in m2.best[1], false);
  for (const bad of [true, 'да', 2, -1, null]) assert.equal('nr' in P.readProgress({...strip(pr), best: {1: {...pr.best[1], nr: bad}}}).best[1], false, String(bad));
});
test('приёмка, п. 3: долг заказов — список по датам; дописываются все победы, каждая один раз, в порядке дат', () => {
  const D1 = '2026-12-24', D2 = '2026-12-25', D3 = '2026-12-26', o0 = P.readOrders(null);
  const owe = [{id: 'pb', d: D2, p: 310}, {id: 'pa', d: D1, p: 250}, {id: 'pc', d: D3, p: 400}];
  const q = P.orderDebt(o0, owe);
  assert.deepEqual(q.parts, {frame: [D1, D2, D3]}); assert.equal(q.n, 3); assert.deepEqual(q.best, {[D1]: 250, [D2]: 310, [D3]: 400});
  assert.equal(P.orderDebt(q, owe), q, 'долг выдан дважды');
  /* прежний вид долга — итог последней победы — читается как раньше, вместе со списком и без двойной выдачи */
  const last = {id: 'pc', sc: {total: 400}, ord: {date: D3, on: D3}};
  assert.deepEqual(P.orderDebt(o0, last).parts, {frame: [D3]});
  const both = P.orderDebt(o0, [...owe.slice(0, 2), last]);
  assert.deepEqual([both.parts, both.best, both.n], [q.parts, q.best, q.n]);
  assert.equal(P.orderDebt(q, [null, 5, {}, {id: 'x'}, {id: 'x', d: 'нет', p: 5}, {id: 'x', d: D1, p: 0}, last]), q);
  /* повтор в ту же дату с лучшим счётом участка не добавляет, счёт даты растёт */
  const again = P.orderDebt(q, [{id: 'pd', d: D1, p: 300}]);
  assert.deepEqual(again.parts, q.parts); assert.equal(again.best[D1], 300); assert.equal(again.n, 3);
  /* победа, забытая списком номеров партий, но учтённая в счёте даты, ничего не меняет */
  const bare = {...q, ids: {}};
  assert.equal(P.orderDebt(bare, owe), bare);
  /* записи заказов нет вовсе (она ни разу не записалась): дни из прогресса не считаются второй раз */
  const pr2 = {...P.newProgress(), days: 5, day: {d: D2, p: 310}, owe: owe.slice(0, 2)}, seed = P.orderSeed(pr2), got = P.orderDebt(P.readOrders(seed), P.owedOf(pr2));
  assert.deepEqual(seed, {old: {}, n: 3}); assert.equal(got.n, 5); assert.deepEqual(got.parts, {frame: [D1, D2]});
  /* без долга счёт последнего дня прежней сборки переносится как «сыгранный раньше» */
  assert.deepEqual(P.orderSeed({...P.newProgress(), days: 4, day: {d: D1, p: 200}}), {old: {[D1]: 200}, n: 4});
  assert.equal(P.orderSeed(P.newProgress()), null); assert.equal(P.orderSeed(null), null);
  /* список в прогрессе: читается терпимо, пустого поля нет, при слиянии копий долги не теряются и не двоятся */
  const pr = P.newProgress();
  assert.equal('owe' in P.readProgress(JSON.parse(JSON.stringify(pr))), false);
  assert.deepEqual(P.readProgress({...pr, owe: [...owe, 'мусор', {id: 'z', d: D1}]}).owe, owe);
  assert.equal('owe' in P.readProgress({...pr, owe: 'мусор'}), false);
  const A = {...pr, owe: owe.slice(0, 2)}, B = {...pr, owe: owe.slice(1)};
  assert.deepEqual(P.mergeProgress(A, B).owe.map(x => x.id).sort(), ['pa', 'pb', 'pc']);
  assert.equal('owe' in P.mergeProgress(pr, pr), false);
  assert.equal(P.owedList(Array.from({length: 30}, (_, i) => ({id: 'p' + i, d: D1, p: 1}))).length, 12);
});

test('приёмка: выкладка не идёт, пока в выкладываемых путях есть незакоммиченное — правка выключателей, новая картинка, правка страницы', async () => {
  const {execFileSync, spawnSync} = await import('node:child_process'), {mkdtempSync, rmSync, writeFileSync, copyFileSync, appendFileSync, mkdirSync} = await import('node:fs'), {tmpdir} = await import('node:os'), {join} = await import('node:path'), {fileURLToPath} = await import('node:url');
  const root = fileURLToPath(new URL('..', import.meta.url)), dir = mkdtempSync(join(tmpdir(), 'tiles-clone-'));
  try {
    execFileSync('git', ['clone', '-q', '--local', '--no-hardlinks', root, dir], {stdio: 'ignore'});
    for (const f of ['deploy-pages.mjs', 'stamp.mjs']) copyFileSync(join(root, 'tools', f), join(dir, 'tools', f));
    const check = () => spawnSync('node', [join(dir, 'tools/deploy-pages.mjs'), '--check'], {encoding: 'utf8'}).status;
    assert.equal(check(), 0, 'чистая копия не принята');
    assert.equal(spawnSync('node', [join(dir, 'tools/deploy-pages.mjs'), '--chek'], {encoding: 'utf8'}).status, 2, 'опечатка в ключе не остановила выкладку');
    appendFileSync(join(dir, 'tools', 'stamp.mjs'), '\n');
    assert.equal(check(), 1, 'незакоммиченная правка сборщика страницы пропущена');
    copyFileSync(join(root, 'tools', 'stamp.mjs'), join(dir, 'tools', 'stamp.mjs'));
    writeFileSync(join(dir, 'offers.json'), '{"v":1,"offers":{"bonus":true,"video":false},"clear":""}');
    assert.equal(check(), 1, 'незакоммиченная правка выключателей пропущена');
    execFileSync('git', ['checkout', '-q', '--', '.'], {cwd: dir}); for (const f of ['deploy-pages.mjs', 'stamp.mjs']) copyFileSync(join(root, 'tools', f), join(dir, 'tools', f));
    assert.equal(check(), 0);
    mkdirSync(join(dir, 'ws'), {recursive: true}); writeFileSync(join(dir, 'ws', 'draft.webp'), 'x');
    assert.equal(check(), 1, 'новая незакоммиченная картинка пропущена');
    rmSync(join(dir, 'ws', 'draft.webp')); appendFileSync(join(dir, 'index.html'), '\n');
    assert.equal(check(), 1, 'незакоммиченная правка страницы пропущена');
    /* пробная сборка при этом берёт выключатели из коммита, а не с диска */
    writeFileSync(join(dir, 'offers.json'), '{"v":1,"offers":{"bonus":true,"video":true},"clear":"x"}');
    const out = join(dir, 'out'); execFileSync('node', [join(dir, 'tools/deploy-pages.mjs'), '--dry', out], {stdio: 'ignore'});
    assert.deepEqual(JSON.parse(readFileSync(join(out, 'offers.json'), 'utf8')), {v: 1, offers: {bonus: false, video: false}, clear: ''});
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

/* CH-07…CH-09: палитры «Хохлома» (№26–40) и «Городец» (№41–60) включены */
const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const vars = k => Object.fromEntries(P.THEME_VARS.map((n, i) => [n, P.THEMES[k][i]]));
const passed = n => { let pr = P.newProgress(); for (let i = 1; i <= n; i++) pr = P.recordWin(pr, {mode: 'main', n: i, p: 300, stars: 2, rv: P.RULES_V, r: 0, s: 0, f: 0, h: 0, sec: 90, norm: 90, pairs: 24, most: 0, date: '2026-12-24', panno: 0}).pr; return pr; };
test('CH-07: расклад идёт в теме своей главы — и новый, и повтор; выбор игрока главнее; после №60 — выбранная или последняя открытая тема', () => {
  assert.deepEqual(P.THEMES_ON, ['pech', 'gzhel', 'khokhloma', 'gorodets']);
  const pr = passed(45);
  assert.deepEqual([5, 11, 25, 26, 40, 41, 60].map(n => P.themeOf(pr, n)), ['pech', 'gzhel', 'gzhel', 'khokhloma', 'khokhloma', 'gorodets', 'gorodets']);
  assert.deepEqual(P.gifts(pr).themes, ['pech', 'gzhel', 'khokhloma', 'gorodets']);
  const mine = P.setTheme(pr, 'khokhloma');
  for (const n of [3, 12, 30, 45, 75]) assert.equal(P.themeOf(mine, n), 'khokhloma', 'выбор игрока не действует на №' + n);
  /* переход между свободной игрой и кампанией настройку не меняет */
  assert.equal(mine.theme, 'khokhloma'); assert.equal(P.readProgress(JSON.parse(JSON.stringify(mine))).theme, 'khokhloma');
  assert.equal(P.themeOf(pr, 75), 'gorodets'); assert.equal(P.themeOf(passed(12), 75), 'gzhel');
  /* закрытую тему выбрать нельзя; в чужой главе новичок видит тему главы, а не свою последнюю */
  assert.equal(P.setTheme(passed(12), 'gorodets').theme, 'auto'); assert.equal(P.themeOf(passed(3), 30), 'khokhloma');
  assert.equal(P.themeOf(P.setTheme(mine, 'auto'), 12), 'gzhel');
});
test('CH-08, CH-09: печать мастера и выделение различимы в каждой теме; «Яркие плитки» дают плитке базовые краски', () => {
  for (const k of P.THEMES_ON) {
    const v = vars(k);
    assert.ok(cr(v['pri-ink'], v.pri) >= 4.5, `${k}: знак печати на её круге ${cr(v['pri-ink'], v.pri).toFixed(2)}`);
    assert.ok(cr(v.pri, v['card-well']) >= 3, `${k}: круг печати на подложке карточки ${cr(v.pri, v['card-well']).toFixed(2)}`);
    assert.ok(Math.min(cr(v.pri, v['t-face']), cr(v.pri, v['t-face2'])) >= 3, `${k}: венец печати на плитке «Уровней»`);
    assert.ok(cr(v.sel, v['g-bg']) >= 3 && cr(v.sel2, v['t-face']) >= 3, `${k}: выделение плитки`);
    assert.ok(cr(v['btn-ink'], v['btn-face2']) >= 4.5 && cr(v['card-ink'], v.card) >= 4.5 && cr(v['g-ink2'], v['g-bg']) >= 4.5, `${k}: текст кнопок, карточек и стола`);
  }
  const css = P.themeCSS();
  for (const k of ['gzhel', 'khokhloma', 'gorodets']) assert.ok(css.includes(`[data-theme="${k}"]{`), k);
  const m = css.match(/\[data-tiles="pech"\]\{([^}]*)\}/); assert.ok(m);
  for (const n of P.TILE_VARS) assert.ok(m[1].includes(`--${n}:${vars('pech')[n]}`), n);
  assert.ok(!/--g-bg|--btn-face|--card:/.test(m[1]), '«Яркие плитки» меняют стол или интерфейс');
});

/* Переменная, объявленная только в блоке «Печи» и не входящая в данные палитр, в остальных темах пуста:
   так полученные звёзды однажды остались без заливки. Блок «Печи» обязан совпадать с THEME_VARS. */
test('CH-02: в блоке «Печи» объявлены ровно переменные палитры, цвет звёзд общий для всех тем', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const block = page.slice(page.indexOf('[data-theme="pech"] {'), page.indexOf('}', page.indexOf('[data-theme="pech"] {')));
  const names = [...block.matchAll(/--([a-z0-9-]+)\s*:/g)].map(m => m[1]);
  assert.deepEqual([...names].sort(), [...P.THEME_VARS].sort());
  const root = page.slice(page.indexOf('\n:root {'), page.indexOf('}', page.indexOf('\n:root {')));
  assert.match(root, /--star:\s*#F9BE2C/);
  for (const rule of ['.star.on', '.s-gold', '.st3 .on']) assert.match(page, new RegExp(rule.replace(/[.]/g, '\\.') + ' \\{[^}]*var\\(--star\\)'), rule);
});
