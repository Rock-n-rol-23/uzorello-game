/* ТЗ 3.2, этап 2, правила и данные: звёзды (ST-01…03), очки (ST-04, ST-05, ST-07), серии (ST-09, ST-10), обучение полке (RK-02, RK-18),
   главы (CH-06), панно главы (PN-01…04, PN-07), мастерская (WS-02, WS-06, WS-07, WS-12), прогресс версии 3 и перенос (§15), личный итог (TM-02) */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PURE as P} from './pure.mjs';
import {mk, row} from './helpers.mjs';
const js = v => JSON.parse(JSON.stringify(v));
const FIX = JSON.parse(readFileSync(new URL('./fixtures/saves-cf0fbe8.json', import.meta.url), 'utf8'));
const D = '2026-12-24';
const win = (pr, w) => P.recordWin(pr, {mode: 'main', date: D, s: 0, f: 0, h: 0, r: 0, sec: 60, norm: 108, pairs: 18, most: 1, panno: 0, rv: 4, ...w});

/* ---------- звёзды §6.1 ---------- */
const q4 = {n: 3, pairs: 18, ser: 0, h: 0, s: 0, f: 0, r: 0, ms: 9e6, cls: 0, rv: 4};
test('ST-01: правила версии 4 — звёзды по помощи, полка разрешена на любой звезде', () => {
  assert.equal(P.RULES_V, 4);
  assert.equal(P.score(q4).stars, 3);
  /* №3 с одним возвратом без прочей помощи — 2★; с двумя переносами на полку без помощи — 3★ */
  assert.equal(P.score({...q4, r: 1}).stars, 2);
  assert.equal(P.score({...q4, s: 2}).stars, 3);
  assert.equal(P.score({...q4, h: 1}).stars, 1);
  assert.equal(P.score({...q4, f: 1}).stars, 1);
  assert.equal(P.score({...q4, h: 1, r: 3}).stars, 1);
  /* очков мало, времени много — на звёзды это больше не влияет; третье место полки тоже */
  assert.equal(P.score({...q4, s: 9, ms: 9e7}).stars, 3);
  /* №1 и №2 при обычной победе — три звезды с любой помощью; лёгкая попытка — одна */
  for (const n of [1, 2]) assert.equal(P.score({...q4, n, h: 2, f: 1, r: 4}).stars, 3);
  assert.equal(P.score({...q4, easy: 1}).stars, 1);
  assert.equal(P.score({...q4, n: 1, easy: 1}).stars, 1);
  /* без версии считаются нынешние правила */
  assert.equal(P.score({...q4, rv: undefined, r: 1}).stars, 2);
});
test('ST-01, MP-07: партия по правилам 3 считает звёзды по доле очков, как раньше', () => {
  const old = {...q4, rv: 3};
  assert.equal(P.score(old).stars, 2);                       /* 180 + 36 + 36 + 18 = 270: вторая звезда с 234, третья с 306 */
  assert.equal(P.score({...old, h: 1, s: 1, f: 1}).stars, 1);
  assert.equal(P.score({...old, ser: 12, ms: 1000}).stars, 3);
  assert.equal(P.score({...old, ser: 12, ms: 1000, r: 5}).stars, 3);  /* возвраты по правилам 3 звёзд не отнимают */
  assert.ok(P.score(old).toNext > 0); assert.deepEqual(P.score(old).miss, []);
  /* запись сборки cf0fbe8 открывается с правилами 3, новая партия пишет 4 */
  for (const k of ['main', 'again', 'hard']) assert.equal(P.restoreGame(js(FIX[k].rec)).c.rv, 3);
  assert.equal(P.rulesOf({}), 3); assert.equal(P.rulesOf({rv: 4}), 4); assert.equal(P.rulesOf({rv: 3}), 3); assert.equal(P.rulesOf({ns: true}), 2); assert.equal(P.rulesOf({rv: 9}), 4);
  const s = P.start(mk([0, 1, 1, 0], row(0, 2, 4, 6)));
  assert.equal(P.packGame({mode: 'main', id: 'a', deck: 'level:1', sil: 0, lvl: 1, rv: 4}, s).rv, 4);
});
test('ST-02, Q-10: недостающие условия следующей звезды — данными и текстом', () => {
  const two = P.score({...q4, r: 1});
  assert.deepEqual(P.starNeed(two), {to: 3, miss: ['ret']});
  assert.equal(P.say('ru', 'starNeed', P.starNeed(two)), 'Для трёх звёзд — без возвратов');
  assert.equal(P.say('ru', 'starNeed', P.starNeed(P.score({...q4, h: 1}))), 'Для двух звёзд — без подсказок');
  assert.equal(P.say('ru', 'starNeed', P.starNeed(P.score({...q4, f: 2}))), 'Для двух звёзд — без перемешивания');
  assert.equal(P.say('ru', 'starNeed', P.starNeed(P.score({...q4, h: 1, f: 2, r: 1}))), 'Для двух звёзд — без подсказок и без перемешивания');
  assert.equal(P.say('ru', 'starNeed', P.starNeed(P.score({...q4, easy: 1}))), 'Для двух и трёх звёзд — обычный повтор');
  assert.equal(P.starNeed(P.score(q4)), null); assert.equal(P.starNeed(P.score({...q4, rv: 3})), null);
  assert.ok(/three stars/.test(P.say('en', 'starNeed', P.starNeed(two))));
  for (const lang of ['ru', 'en']) for (const q of [{...q4, r: 1}, {...q4, h: 1}, {...q4, f: 1}, {...q4, h: 1, f: 1}, {...q4, easy: 1}]) assert.ok(!/undefined/.test(P.say(lang, 'starNeed', P.starNeed(P.score(q)))));
});
test('ST-03: звёзды и лучший счёт хранятся раздельно и только растут; рекорд помечен версией правил', () => {
  let pr = win(P.newProgress(), {n: 7, p: 300, stars: 3}).pr;
  assert.deepEqual([pr.best[7].p, pr.best[7].s, pr.best[7].v], [300, 3, 4]);
  /* больше очков и меньше звёзд: растёт только счёт */
  const r = win(pr, {n: 7, p: 340, stars: 1, h: 1, r: 1, rv: 4});
  assert.equal(r.up, true); assert.equal(r.star, false);
  assert.deepEqual([r.pr.best[7].p, r.pr.best[7].s], [340, 3]);
  /* меньше очков и больше звёзд — растут только звёзды; версия рекорда не меняется */
  pr = win(P.newProgress(), {n: 8, p: 400, stars: 1, rv: 3}).pr;
  const r2 = win(pr, {n: 8, p: 250, stars: 3, rv: 4});
  assert.deepEqual([r2.pr.best[8].p, r2.pr.best[8].s, r2.pr.best[8].v], [400, 3, 3]);
  assert.equal(r2.star, true); assert.equal(r2.up, false);
  /* у рекорда прежней сборки версии нет: она неизвестна и не придумывается */
  const old = P.readProgress({v: 2, hard: {}, best: {5: {p: 200, s: 2, t: 50, d: D, h: 1}}});
  assert.equal(old.best[5].v, undefined); assert.equal(old.best[5].nr, undefined);
  assert.equal(win(old, {n: 5, p: 150, stars: 3}).pr.best[5].v, undefined);
  assert.equal(win(old, {n: 5, p: 250, stars: 3}).pr.best[5].v, 4);
});
test('§15.1: признак прохождения без возвратов; у прежних побед он неизвестен', () => {
  let pr = win(P.newProgress(), {n: 4, p: 100, stars: 2, r: 2}).pr;
  assert.equal(pr.best[4].nr, 0);
  pr = win(pr, {n: 4, p: 90, stars: 3, r: 0}).pr;
  assert.equal(pr.best[4].nr, 1);
  pr = win(pr, {n: 4, p: 80, stars: 2, r: 1}).pr;
  assert.equal(pr.best[4].nr, 1);                              /* однажды пройдено без возвратов — признак остаётся */
  /* число возвратов неизвестно (партия из прежней сборки): признак не трогается */
  const q = win(P.newProgress(), {n: 6, p: 100, stars: 1, r: null}).pr;
  assert.equal(q.best[6].nr, undefined);
  assert.equal(P.readProgress(js(pr)).best[4].nr, 1);
});

/* ---------- очки §6.2 ---------- */
test('ST-04, Q-31: формула очков — три пары одной семьи дают 10 + 20 + 20', () => {
  /* база 10 за пару, серия +10 за пару той же семьи, что предыдущая */
  const fam = f => P.FAMILY.findIndex(x => x === f), a = fam(5), b = P.FAMILY.findIndex((x, i) => x === 5 && i !== a), c = P.FAMILY.findIndex((x, i) => x === 5 && i !== a && i !== b);
  let s = P.start(mk([a, b, c, c, b, a], row(0, 2, 4, 6, 8, 10)));
  s = P.pair(s, 0, 5); s = P.pair(s, 1, 4); s = P.pair(s, 2, 3);
  assert.equal(s.ser, 2); assert.equal(s.most, 3);
  const r = P.score({n: 3, pairs: 3, ser: s.ser, h: 1, s: 1, f: 1, ms: 9e6, rv: 4});
  assert.equal(r.base + r.series, 50);
  /* бонусы 20, 20 и 10 % базы, темп +2 за секунду быстрее нормы и не больше 20 % базы, класс ×1,5 и ×2 */
  const full = P.score({n: 20, pairs: 18, ser: 0, h: 0, s: 0, f: 0, ms: 1000, rv: 4});
  assert.deepEqual([full.base, full.hint, full.shelf, full.mix, full.pace, full.total], [180, 36, 36, 18, 36, 306]);
  assert.equal(P.score({n: 20, pairs: 18, ser: 0, h: 0, s: 0, f: 0, ms: 100000, rv: 4}).pace, 16);     /* 108 − 100 = 8 с быстрее нормы */
  assert.equal(P.score({n: 20, pairs: 18, ser: 0, h: 0, s: 0, f: 0, ms: 107999, rv: 4}).pace, 2);      /* секунды округляются вниз */
  assert.equal(P.score({n: 20, pairs: 18, ser: 0, h: 0, s: 0, f: 0, ms: 1000, cls: 2, rv: 4}).total, 459);
  assert.equal(P.score({n: 20, pairs: 18, ser: 0, h: 0, s: 0, f: 0, ms: 1000, cls: 3, rv: 4}).total, 612);
  /* счёт от версии правил не зависит: меняются только звёзды */
  for (const x of [{h: 1}, {s: 3}, {f: 2}, {ser: 7}, {ms: 50000}, {cls: 2}]) { const q = {n: 20, pairs: 18, ser: 0, h: 0, s: 0, f: 0, ms: 9e6, ...x}; assert.equal(P.score({...q, rv: 4}).total, P.score({...q, rv: 3}).total); }
});
test('ST-05: норма 6 секунд на пару — 108 с на 18 пар', () => {
  assert.equal(P.NORM, 6); assert.equal(P.score({...q4, pairs: 18}).norm, 108);
});
test('Q-31: учебная раздача m3:3:base:12:11 — «Мельница → Снежинка → Ромб» даёт 40, «Снежинка → Мельница → Ромб» — 30, остаток один', () => {
  const part = P.dealParts(4, 'base', {ver: 3})[0];
  assert.equal(part.deck, 'm3:3:base:12:11');
  const s0 = P.startPart(part, 2), MILL = 26, SNOW = 37, DIAMOND = 7;
  assert.deepEqual([P.FAMILY[MILL], P.FAMILY[SNOW], P.FAMILY[DIAMOND]], [2, 5, 5]);
  assert.equal(P.WORDS.ru[MILL][0], 'мельница'); assert.equal(P.WORDS.ru[SNOW][0], 'снежинка'); assert.equal(P.WORDS.ru[DIAMOND][0], 'ромб');
  const take = (s, face) => { const p = P.pairs(s).find(([a]) => s.tiles[a].face === face); assert.ok(p, 'нет открытой пары: ' + P.WORDS.ru[face][0]); return P.pair(s, p[0], p[1]); };
  const pts = s => 10 * (s.tiles.length / 2 - P.leftPairs(s) + s.ser);
  const a = [MILL, SNOW, DIAMOND].reduce(take, s0), b = [SNOW, MILL, DIAMOND].reduce(take, s0);
  assert.equal(pts(a), 40); assert.equal(pts(b), 30);
  assert.deepEqual(a.gone, b.gone);
  /* подпись серии называет длину и «+10», множителя в ней нет */
  assert.equal(P.say('ru', 'serLine', {f: 1, k: 3}), 'Лес и поле · серия 3 · +10');
  assert.ok(!/[×x]\s*\d|утро/i.test(P.say('ru', 'serLine', {f: 5, k: 3}) + P.say('en', 'serLine', {f: 5, k: 3})));
});
test('ST-04: в звание идут лучшие очки кампании, улучшение даёт только разницу; заказ дня — лучший результат даты', () => {
  let pr = win(P.newProgress(), {n: 5, p: 300, stars: 2}).pr;
  assert.equal(P.points(pr), 300);
  pr = win(pr, {n: 5, p: 320, stars: 2}).pr; assert.equal(P.points(pr), 320);
  pr = win(pr, {n: 5, p: 320, stars: 3}).pr; assert.equal(P.points(pr), 320);
  pr = win(pr, {n: 5, p: 100, stars: 3}).pr; assert.equal(P.points(pr), 320);
  const day = (pr, p, date = D) => P.recordWin(pr, {mode: 'day', n: 0, p, stars: 1, s: 0, f: 0, h: 0, sec: 60, norm: 72, pairs: 12, most: 1, date, deal: date, panno: 1, rv: 4}).pr;
  pr = day(pr, 200); assert.equal(P.points(pr), 520);
  pr = day(pr, 230); assert.equal(P.points(pr), 550);
  pr = day(pr, 230); pr = day(pr, 90); assert.equal(P.points(pr), 550);
  pr = day(pr, 100, '2026-12-25'); assert.equal(P.points(pr), 650);
  /* заказ дня звёзд главы не меняет */
  assert.equal(P.starsOf(pr), 3);
  /* лёгкая попытка очков звания не даёт */
  const easy = win(P.newProgress(), {n: 9, p: 500, stars: 1, easy: 1});
  assert.equal(P.points(easy.pr), 0); assert.equal(easy.pr.best[9].s, 1); assert.equal(easy.up, false);
});
test('ST-07: «Быстрая рука» — обычная победа с №3 за время не выше 80 % нормы; сохранённые знаки не отзываются', () => {
  const fast = (n, sec, x = {}) => win(P.newProgress(), {n, p: 100, stars: 3, sec, norm: 100, pairs: 10, ...x}).marks.includes('fast');
  assert.equal(fast(3, 80), true); assert.equal(fast(3, 81), false);
  assert.equal(fast(2, 10), false); assert.equal(fast(1, 10), false);
  assert.equal(fast(3, 10, {easy: 1}), false);
  /* знак за три звезды следует §6.1: три звезды с №3 */
  assert.equal(win(P.newProgress(), {n: 3, p: 10, stars: P.score({...q4, s: 5}).stars}).marks.includes('three'), true);
  assert.equal(win(P.newProgress(), {n: 3, p: 900, stars: P.score({...q4, r: 1}).stars}).marks.includes('three'), false);
  /* знак, полученный по прежним правилам, остаётся и второй раз не выдаётся */
  const old = P.readProgress({v: 2, hard: {}, best: {4: {p: 500, s: 3, t: 30, d: D, h: 1}}, marks: {three: '2026-12-01', fast: '2026-12-01'}});
  const r = win(old, {n: 4, p: 100, stars: 1, sec: 500, norm: 100, h: 1});
  assert.equal(r.pr.marks.three, '2026-12-01'); assert.equal(r.pr.marks.fast, '2026-12-01'); assert.ok(!r.marks.includes('three') && !r.marks.includes('fast'));
});

/* ---------- серии как обучение ---------- */
test('ST-09: цель на серию показывается, только если серия достижима и расклад потом разбирается', () => {
  assert.deepEqual(P.SERIES_GOAL, {4: 2, 5: 3});
  /* №4 и №5 нынешней карты: цель есть, найденный порядок правда собирает серию и оставляет разбираемое поле */
  for (const [n, form] of [[4, 'base'], [5, 'tall'], [5, 'base']]) {
    const s = P.startPart(P.dealParts(n, form, {ver: P.MAP_V})[0], 2), g = P.seriesGoal(s, P.SERIES_GOAL[n]);
    assert.ok(g, `№${n} ${form}: цель не нашлась`);
    const end = g.moves.reduce((x, [a, b]) => P.pair(x, a, b), s);
    assert.ok(end.most >= P.SERIES_GOAL[n]); assert.equal(P.solve(end, 20000).status, 'solved');
  }
  /* Q-32: раздача, где двух пар одной семьи подряд не снять: цель скрыта */
  const fam = f => P.FAMILY.findIndex(x => x === f);
  const no = P.start(mk([fam(0), fam(1), fam(2), fam(2), fam(1), fam(0)], row(0, 2, 4, 6, 8, 10)));
  assert.equal(P.seriesGoal(no, 2), null);
  /* серия есть, но после неё поле не разбирается: цель тоже скрыта */
  const a = fam(5), b = P.FAMILY.findIndex((x, i) => x === 5 && i !== a);
  const yes = P.start(mk([a, b, b, a], row(0, 2, 4, 6)));
  assert.deepEqual(P.seriesGoal(yes, 2).moves.length, 2);
  assert.equal(P.seriesGoal(yes, 3), null);
});
test('ST-10: сигнал о продолжении серии — только когда пара той же семьи открыта; после прерывания ложного продолжения нет', () => {
  const a = P.FAMILY.findIndex(x => x === 1), b = P.FAMILY.findIndex((x, i) => x === 1 && i !== a), c = P.FAMILY.findIndex(x => x === 3);
  let s = P.start(mk([a, b, c, c, b, a], row(0, 2, 4, 6, 8, 10)));
  assert.equal(P.seriesMore(s), null);                         /* до первой пары семьи нет */
  s = P.pair(s, 0, 5);
  assert.equal(P.seriesMore(s), 1);                            /* открыта вторая пара «Леса и поля» */
  assert.equal(P.seriesMore(P.snap(s)), null);                 /* подсказка прервала серию */
  const t = P.pair(s, 1, 4);
  assert.equal(t.run, 2); assert.equal(P.seriesMore(t), null); /* осталась пара другой семьи */
  assert.equal(P.say('ru', 'serLine', {f: t.fam, k: t.run}), 'Лес и поле · серия 2 · +10');
  assert.ok(P.say('ru', 'serMore', {f: 1}).startsWith('Лес и поле')); assert.ok(P.say('en', 'serMore', {f: 1}).startsWith('Forest and field'));
});

/* ---------- обучение полке ---------- */
test('RK-02: на №1–5 две ячейки полки и третья по кнопке', () => {
  for (let n = 1; n <= 5; n++) assert.deepEqual(P.mapLevel(n).cap, [2, 3], '№' + n);
});
test('RK-18: вопрос «что отложить, чтобы открыть сразу две пары» задаётся только при безопасном ответе', () => {
  /* столбик: верхняя плитка закрывает две пары — отложить её, и откроются обе */
  const pos = [{x: 0, y: 0, z: 0}, {x: 2, y: 0, z: 0}, {x: 4, y: 0, z: 0}, {x: 6, y: 0, z: 0}, {x: 0, y: 0, z: 1}, {x: 6, y: 0, z: 1}, {x: 3, y: 4, z: 0}, {x: 5, y: 4, z: 0}];
  const s = P.start(mk([0, 1, 1, 0, 2, 3, 3, 2], pos));
  const ans = P.twoPairs(s, 20000);
  for (const a of ans) { const x = P.shelve(s, a); assert.ok(new Set(P.pairs(x).map(([i]) => x.tiles[i].face)).size >= 2); assert.equal(P.solve(x, 20000).status, 'solved'); }
  /* пары на поле уже есть — вопроса нет; полка занята — тоже */
  const open = P.start(mk([0, 1, 1, 0], row(0, 2, 4, 6)));
  assert.deepEqual(P.twoPairs(open, 20000), []);
  assert.equal(P.TXT.ru.twoQ, 'Что отложить, чтобы открыть сразу две пары?');
  assert.ok(P.TXT.en.twoQ && P.TXT.ru.selfPick && P.TXT.en.selfPick);
});
/* настоящее положение на №3: после двенадцати пар открытых пар нет, плитка 27 открывает сразу две пары и оставляет расклад разбираемым */
const N3_PATH = [[4, 28], [0, 3], [1, 24], [5, 11], [2, 10], [6, 18], [19, 34], [20, 23], [12, 21], [33, 35], [29, 32], [22, 30]];
const n3 = () => N3_PATH.reduce((s, [a, b]) => P.pair(s, a, b), P.startPart(P.dealParts(3, 'tall', {ver: 3})[0]));
test('RK-18: на №3 есть положение с непустым ответом — плитка 27; ответ открывает две пары разных рисунков и оставляет расклад разбираемым', () => {
  const s = n3();
  assert.equal(P.pairs(s).length, 0); assert.equal(P.cleared(s), false);
  const ans = P.twoPairs(s, 20000);
  /* проверка не пустая: если twoPairs вернёт [], тест падает здесь */
  assert.deepEqual(ans, [27]);
  for (const a of ans) { const x = P.shelve(s, a); assert.ok(new Set(P.pairs(x).map(([i]) => x.tiles[i].face)).size >= 2); assert.equal(P.solve(x, 20000).status, 'solved'); }
  /* остальные открытые плитки ответом не считаются: либо открывают меньше двух рисунков, либо ломают расклад */
  const others = s.tiles.map((_, i) => i).filter(i => P.open(s, i) && i !== 27);
  assert.ok(others.length > 0);
  for (const a of others) { const x = P.shelve(s, a); assert.ok(new Set(P.pairs(x).map(([i]) => x.tiles[i].face)).size < 2 || P.solve(x, 20000).status !== 'solved', 'плитка ' + a); }
  /* полка занята — вопроса нет */
  assert.deepEqual(P.twoPairs({...s, cap: 0}, 20000), []);
});
test('RK-18, RK-02: совет по кнопке не спорит с вопросом — называет плитку из ответа, а без вопроса остаётся прежним', () => {
  const s = n3();
  const plain = P.shelfPlan(s, 20000, 0);
  assert.equal(plain.a, 17);                                   /* обычный совет называет другую плитку: это и было расхождением */
  const led = P.shelfPlan(s, 20000, 0, P.twoPairs(s, 20000));
  assert.equal(led.a, 27); assert.equal(led.sure, true); assert.ok(led.pair);
  assert.deepEqual(P.shelfPlan(s, 20000, 0, []), plain);
  /* эпизод привязан к положению: ключ положения после хода другой, после отмены — прежний */
  const k = P.posKey(s), x = P.shelve(s, 27);
  assert.notEqual(P.posKey(x), k); assert.equal(P.posKey(P.undo(x)), k);
});
test('RK-18: правильными считаются все подходящие переносы', () => {
  /* два одинаковых узла: верхняя плитка лежит на четырёх, под ней её пара и половинки трёх пар, вторые половинки стоят отдельно.
     Открытых пар нет; отложить любую из двух верхних — откроются четыре пары (одна — с самой отложенной), и расклад разбирается. Обе верхние — ответ, других ответов нет */
  const node = (dx, f) => ({pos: [{x: dx, y: 0, z: 0}, {x: dx + 2, y: 0, z: 0}, {x: dx, y: 2, z: 0}, {x: dx + 2, y: 2, z: 0}, {x: dx + 1, y: 1, z: 1}, {x: dx + 10, y: 0, z: 0}, {x: dx + 10, y: 3, z: 0}, {x: dx + 10, y: 6, z: 0}], faces: [f, f + 1, f + 2, f + 3, f + 2, f, f + 1, f + 3]});
  const a = node(0, 0), b = node(20, 4), s = P.start(mk([...a.faces, ...b.faces], [...a.pos, ...b.pos]));
  assert.equal(P.pairs(s).length, 0);
  assert.deepEqual(P.twoPairs(s, 20000), [4, 12]);
  for (const t of [4, 12]) { const x = P.shelve(s, t); assert.equal(new Set(P.pairs(x).map(([i]) => x.tiles[i].face)).size, 4); assert.equal(P.solve(x, 20000).status, 'solved'); }
  /* одна пара уже открыта — вопроса нет */
  assert.deepEqual(P.twoPairs(P.start(mk([0, 1, 1, 0], row(0, 2, 4, 6))), 20000), []);
});
test('ST-02 (замечание проверки): уже полученную звезду игра не просит', () => {
  /* на №3 три звезды, повтор с подсказкой дал одну: цель — не «для двух звёзд», а панно главы */
  let pr = win(P.newProgress(), {n: 3, p: 300, stars: 3}).pr;
  const weak = P.score({...q4, h: 1});
  pr = win(pr, {n: 3, p: weak.total, stars: weak.stars, mode: 'again'}).pr;
  assert.equal(pr.best[3].s, 3);
  assert.equal(P.nearGoal(pr, 3, weak).goal, 'panno');
  /* на номере две звезды, повтор с подсказкой и перемешиванием: просят третью — без подсказок, без перемешивания и без возвратов */
  let p2 = win(P.newProgress(), {n: 3, p: 300, stars: 2}).pr;
  const w2 = P.score({...q4, h: 1, f: 1});
  p2 = win(p2, {n: 3, p: w2.total, stars: w2.stars, mode: 'again'}).pr;
  assert.deepEqual(P.nearGoal(p2, 3, w2), {goal: 'star', to: 3, miss: ['hint', 'mix', 'ret']});
  assert.equal(P.say('ru', 'goal', P.nearGoal(p2, 3, w2)), 'Для трёх звёзд — без подсказок и без перемешивания и без возвратов');
  /* первая победа с одной звездой: просят вторую, как раньше */
  const first = win(P.newProgress(), {n: 3, p: weak.total, stars: 1});
  assert.deepEqual(P.nearGoal(first.pr, 3, weak), {goal: 'star', to: 2, miss: ['hint']});
  /* две звезды и снова две: третья — без возвратов */
  const two = P.score({...q4, r: 1}), p3 = win(P.newProgress(), {n: 3, p: two.total, stars: 2}).pr;
  assert.deepEqual(P.nearGoal(p3, 3, two), {goal: 'star', to: 3, miss: ['ret']});
});
test('ST-04, RK-11 (замечание проверки): лёгкая победа не даёт очков звания и печати ни в кампании, ни в раскладе дня', () => {
  const day = P.recordWin(P.newProgress(), {mode: 'day', n: 0, p: 200, easy: 1, stars: 1, date: D, deal: D, sec: 60, pairs: 18});
  assert.equal(day.pr.pts, 0); assert.equal(P.points(day.pr), 0); assert.equal(day.pr.day.p, 0);
  /* обычная победа той же даты после лёгкой засчитывается целиком */
  const real = P.recordWin(day.pr, {mode: 'day', n: 0, p: 200, stars: 3, date: D, deal: D, sec: 60, pairs: 18});
  assert.equal(real.pr.pts, 200); assert.equal(real.pr.days, 1);
  const main = win(P.newProgress(), {n: 10, p: 500, stars: 1, easy: 1});
  assert.equal(P.points(main.pr), 0); assert.equal(main.pr.best[10].p, 0); assert.equal(main.pr.best[10].s, 1);
  /* трудный расклад в лёгкой попытке печати не даёт */
  const c = {mode: 'main', deck: 'm3:9:base:1:1', lvl: 10};
  assert.equal(P.isHard(c), true); assert.equal(P.isHard({...c, easy: 1}), false);
});

/* ---------- главы данными ---------- */
test('CH-06, CH-01: глава описана данными — диапазон, имена, тема, сетка панно, восемь узоров, награды финала', () => {
  assert.deepEqual(P.CHAPTERS.map(c => [c.from, c.to]), [[1, 10], [11, 25], [26, 40], [41, 60]]);
  assert.deepEqual(P.CHAPTERS.map(c => c.name.ru), ['Первая мастерская', 'Гжель', 'Хохлома', 'Городец']);
  assert.deepEqual(P.CHAPTERS.map(c => c.name.en), ['First Workshop', 'Gzhel', 'Khokhloma', 'Gorodets']);
  assert.deepEqual(P.CHAPTERS.map(c => c.theme), ['pech', 'gzhel', 'khokhloma', 'gorodets']);
  assert.deepEqual(P.CHAPTERS.map(c => c.grid), [[5, 2], [5, 3], [5, 3], [5, 4]]);
  assert.deepEqual(P.CHAPTERS.map(c => c.gift), [{tier: 1, table: 'oak'}, {tier: 2, table: 'gzhel'}, {tier: 3, table: 'khokhloma'}, {tier: 4, table: 'gorodets'}]);
  for (const c of P.CHAPTERS) {
    assert.equal(c.grid[0] * c.grid[1], c.to - c.from + 1);
    assert.equal(new Set(c.motifs).size, 8); assert.ok(c.motifs.every(m => Number.isInteger(m) && m >= 0 && m < P.FAMILY.length));
    assert.equal(typeof c.id, 'string'); assert.equal(typeof c.style, 'string');
  }
  assert.equal(P.LAST, 60);
  /* имя главы по номеру расклада на двух языках; за последней главой — свободные расклады */
  assert.equal(P.chapterAt(11, 'ru'), 'Гжель'); assert.equal(P.chapterAt(10, 'en'), 'First Workshop'); assert.equal(P.chapterAt(60, 'ru'), 'Городец');
  assert.equal(P.chapterAt(61, 'ru'), 'Свободные расклады'); assert.equal(P.chapterAt(61, 'en'), 'Free deals');
  assert.equal(P.say('ru', 'chap', {i: 1}), 'Гжель'); assert.equal(P.say('en', 'chap', {i: 0}), 'First Workshop');
  /* пронумерованных глав в текстах игры не осталось */
  for (const lang of ['ru', 'en']) for (let i = 0; i < 4; i++) assert.ok(!/Глава \d|Chapter \d/.test(P.say(lang, 'chap', {i})));
});
test('CH-06: тестовая глава добавляется строкой данных — правила менять не нужно', () => {
  const extra = {id: 'test', from: 61, to: 70, star: [150, 190], name: {ru: 'Проба', en: 'Trial run'}, theme: 'pech', grid: [5, 2], motifs: [0, 1, 2, 3, 4, 5, 6, 7], style: 'base', gift: {tier: 5, table: 'test'}};
  const ch = [...P.CHAPTERS, extra];
  assert.equal(P.chapterOf(65, ch), 4); assert.equal(P.chapterOf(71, ch), 5); assert.equal(P.chapterName(4, 'ru', ch), 'Проба'); assert.equal(P.chapterAt(70, 'en', ch), 'Trial run');
  const cells = new Set();
  for (let n = 1; n <= 70; n++) { const c = P.pannoCell(n, ch); assert.ok(c, '№' + n); cells.add(c.ch + ':' + c.r + ':' + c.c); }
  assert.equal(cells.size, 70);
  let pr = P.newProgress();
  for (let n = 1; n <= 70; n++) pr = win(pr, {n, p: 10, stars: 1}).pr;
  const pn = P.chapterPanno(pr, 4, ch);
  assert.deepEqual([pn.cols, pn.rows, pn.got, pn.of, pn.full], [5, 2, 10, 10, true]);
  const g = P.gifts(pr, ch);
  assert.equal(g.tier, 5); assert.deepEqual(g.tables, ['plank', 'oak', 'gzhel', 'khokhloma', 'gorodets', 'test']);
});

/* ---------- панно главы ---------- */
test('PN-01, PN-03: у каждого из 60 номеров ровно одна клетка; ряды зеркальны', () => {
  const seen = new Set();
  for (let n = 1; n <= 60; n++) {
    const c = P.pannoCell(n), q = P.CHAPTERS[c.ch];
    assert.ok(c.r >= 0 && c.r < q.grid[1] && c.c >= 0 && c.c < q.grid[0], '№' + n);
    assert.equal(c.m, (Math.abs(c.c - 2) + 2 * c.r) % 8); assert.equal(c.face, q.motifs[c.m]);
    seen.add(c.ch + ':' + c.r + ':' + c.c);
  }
  assert.equal(seen.size, 60);
  assert.equal(P.pannoCell(0), null); assert.equal(P.pannoCell(61), null); assert.equal(P.pannoCell(1.5), null);
  /* снизу вверх, слева направо: №1 — нижний левый, №5 — нижний правый, №6 — второй ряд слева */
  assert.deepEqual([P.pannoCell(1).r, P.pannoCell(1).c], [0, 0]); assert.deepEqual([P.pannoCell(5).r, P.pannoCell(5).c], [0, 4]); assert.deepEqual([P.pannoCell(6).r, P.pannoCell(6).c], [1, 0]);
  assert.deepEqual([P.pannoCell(11).ch, P.pannoCell(11).r, P.pannoCell(11).c], [1, 0, 0]);
  /* полный ряд симметричен относительно средней колонки */
  for (let i = 0; i < 4; i++) { const pn = P.chapterPanno(P.newProgress(), i); for (let r = 0; r < pn.rows; r++) { const line = pn.cells.filter(c => c.r === r).sort((a, b) => a.c - b.c).map(c => c.face); assert.deepEqual(line, [...line].reverse()); } }
});
test('PN-02, PN-07: клетки выводятся из пройденных номеров — после №13 на втором панно три узора; при открытом №18 — 10 и 7', () => {
  let pr = P.newProgress();
  for (let n = 1; n <= 13; n++) pr = win(pr, {n, p: 10, stars: 1}).pr;
  assert.equal(P.chapterPanno(pr, 0).got, 10); assert.equal(P.chapterPanno(pr, 0).full, true); assert.equal(P.chapterPanno(pr, 1).got, 3);
  assert.deepEqual(P.chapterPanno(pr, 1).cells.filter(c => c.on).map(c => c.n), [11, 12, 13]);
  /* повтор клетку второй раз не заполняет */
  pr = win(pr, {n: 13, p: 500, stars: 3}).pr; assert.equal(P.chapterPanno(pr, 1).got, 3);
  /* игрок прежней сборки стоит в незаконченном №18: пройдены №1–17, рекорд 0 очков победу не отменяет */
  const old = P.migrateProgress({v: 2, hard: {10: D}, best: {1: {p: 100, s: 2, t: 20, d: D, h: 1}}}, {lvl: 18});
  assert.equal(Object.keys(old.best).length, 17); assert.equal(old.best[17].p, 0); assert.equal(old.next, 18);
  assert.equal(P.chapterPanno(old, 0).got, 10); assert.equal(P.chapterPanno(old, 1).got, 7); assert.equal(P.chapterPanno(old, 2).got, 0);
  /* число клеток равно числу уникальных побед кампании; лёгкая победа клетку тоже заполняет */
  assert.equal([0, 1, 2, 3].reduce((a, i) => a + P.chapterPanno(old, i).got, 0), Object.keys(old.best).length);
  assert.equal(P.chapterPanno(win(P.newProgress(), {n: 1, p: 50, stars: 1, easy: 1}).pr, 0).got, 1);
  /* у варианта оформления свой идентификатор: смена оформления прогресс не трогает */
  assert.equal(P.chapterPanno(old, 1).style, 'art'); assert.equal(P.chapterPanno(old, 0).style, 'base'); assert.equal(P.chapterPanno(old, 1).id, 'gzhel');
  assert.equal(P.chapterPanno(old, 9), null);
});

/* ---------- мастерская ---------- */
test('WS-02: расписание из 28 шагов приложения Д — 15 крупных и 13 малых, пять на этапе 2', () => {
  assert.equal(P.WS_STEPS.length, 28);
  assert.equal(P.WS_STEPS.filter(q => q.big).length, 15); assert.equal(P.WS_STEPS.filter(q => !q.big).length, 13);
  assert.deepEqual(P.WS_STEPS.filter(q => q.st === 2).map(q => q.n), [1, 3, 5, 8, 10]);
  assert.equal(P.WS_STEPS.filter(q => q.st === 6).length, 23);
  assert.equal(new Set(P.WS_STEPS.map(q => q.id)).size, 28); assert.equal(new Set(P.WS_STEPS.map(q => q.n)).size, 28);
  const ns = P.WS_STEPS.map(q => q.n);
  assert.equal(ns[0], 1); assert.equal(ns[27], 60);
  for (let i = 1; i < ns.length; i++) assert.ok(ns[i] - ns[i - 1] >= 1 && ns[i] - ns[i - 1] <= 3, 'шаг ' + ns[i]);
  /* у каждого шага есть подпись на двух языках; запрещённого слова в них нет */
  for (const q of P.WS_STEPS) for (const lang of ['ru', 'en']) { const text = P.say(lang, 'wsStep', {step: q.id}); assert.ok(text && text.length > 5, q.id); assert.ok(!/израз/i.test(text), text); }
});
test('WS-02, WS-06: шаги выводятся из пройденных номеров; показанное хранится отдельно; повтор шага не выдаёт', () => {
  let pr = P.newProgress();
  assert.deepEqual(P.wsEarned(pr), []); assert.equal(P.WS_STAGE, 6);   /* графика этапа 6 вышла: показываются все 28 шагов */
  for (const n of [1, 2, 3]) pr = win(pr, {n, p: 10, stars: 3}).pr;
  assert.deepEqual(P.wsEarned(pr).map(q => q.id), ['frame', 'lamp']);
  assert.deepEqual(P.wsFresh(pr).map(q => q.id), ['frame', 'lamp']);
  pr = P.wsSee(pr, ['frame']);
  assert.deepEqual(P.wsFresh(pr).map(q => q.id), ['lamp']);
  assert.equal(P.wsSee(pr, ['frame']), pr); assert.equal(P.wsSee(pr, ['нет такого']), pr);
  pr = P.wsSee(pr, ['lamp']);
  pr = win(pr, {n: 3, p: 900, stars: 3}).pr;                    /* повтор пройденного */
  assert.deepEqual(P.wsFresh(pr), []);
  /* шаги этапа 6 до выхода графики не выдавались (stage 2), а после — восстанавливаются из прогресса */
  for (let n = 4; n <= 26; n++) pr = win(pr, {n, p: 10, stars: 1}).pr;
  assert.deepEqual(P.wsEarned(pr, 2).map(q => q.n), [1, 3, 5, 8, 10]);
  assert.deepEqual(P.wsEarned(pr).map(q => q.n), [1, 3, 5, 8, 10, 11, 13, 15, 18, 20, 23, 25, 26]);
  assert.deepEqual(P.wsEarned(pr, 6).map(q => q.n), [1, 3, 5, 8, 10, 11, 13, 15, 18, 20, 23, 25, 26]);
  assert.equal(P.wsStepOf(5).id, 'walls'); assert.equal(P.wsStepOf(4), null);
  assert.deepEqual(js(P.readProgress(js(pr)).seen), js(pr.seen));
});
test('WS-06: существующий игрок получает итоговое состояние без цепочки старых наград; повторный перенос ничего не меняет', () => {
  const best = {}; for (let n = 1; n <= 25; n++) best[n] = {p: 100 + n, s: 2, t: 50, d: D, h: 0};
  const pr = P.migrateProgress({v: 2, hard: {10: D, 15: D}, best, pts: 300, marks: {first: D}}, {lvl: 26});
  assert.equal(pr.v, 3);
  assert.deepEqual(P.wsFresh(pr), []); assert.deepEqual(P.wsFresh(pr, 6), []);
  assert.deepEqual(pr.seen.ch, [0, 1]);                         /* глава 3 только открыта: знакомство с ней ещё впереди */
  assert.deepEqual(js(P.migrateProgress(js(pr), {lvl: 26})), js(pr));
  /* новая победа после переноса — обычный новый шаг */
  const next = win(pr, {n: 26, p: 10, stars: 1}).pr;
  assert.deepEqual(P.wsFresh(next, 6).map(q => q.n), [26]);
  /* новый игрок: всё показывается по ходу игры */
  assert.deepEqual(P.newProgress().seen, {ws: [], ch: [], st: P.WS_STAGE});
});
test('WS-07, Q-25: финал главы даёт ярус и стол один раз; повтор №10 ничего не добавляет', () => {
  let pr = P.newProgress();
  assert.deepEqual(P.gifts(pr), {tier: 0, tables: ['plank'], themes: ['pech']});
  for (let n = 1; n <= 10; n++) pr = win(pr, {n, p: 10, stars: 1}).pr;
  assert.deepEqual(P.gifts(pr), {tier: 1, tables: ['plank', 'oak'], themes: ['pech', 'gzhel']});
  assert.equal(P.tableOf(pr), 'oak');
  const again = win(pr, {n: 10, p: 900, stars: 3, mode: 'again'}).pr;
  assert.deepEqual(P.gifts(again), P.gifts(pr)); assert.deepEqual(P.wsEarned(again).length, P.wsEarned(pr).length);
  /* стол выбирается из открытых; чужой не ставится */
  assert.equal(P.tableOf(P.setTable(pr, 'plank')), 'plank'); assert.equal(P.setTable(pr, 'gzhel'), pr); assert.equal(P.tableOf(P.setTable(P.setTable(pr, 'plank'), 'auto')), 'oak');
  /* тема: «как в главе» или открытая; недоступная тема заменяется базовой палитрой */
  assert.equal(P.themeOf(pr, 5), 'pech'); assert.equal(P.themeOf(pr, 11), 'gzhel'); assert.equal(P.themeOf(pr, 30), 'khokhloma'); assert.equal(P.themeOf(pr, 30, ['pech', 'gzhel']), 'pech'); assert.equal(P.themeOf(pr, 45), 'gorodets');
  assert.equal(P.themeOf(P.setTheme(pr, 'pech'), 11), 'pech'); assert.equal(P.setTheme(pr, 'gorodets'), pr); assert.equal(P.themeOf(P.setTheme(P.setTheme(pr, 'pech'), 'auto'), 11), 'gzhel');
  assert.equal(P.themeOf(pr, 75), 'gzhel');                      /* свободные расклады — в последней открытой теме */
});
test('WS-12: выбор занавесок можно отложить и поменять; он переживает запись', () => {
  let pr = P.newProgress();
  assert.equal(pr.decor.curtains, 0);
  pr = P.setDecor(pr, 2); assert.equal(pr.decor.curtains, 2);
  pr = P.setDecor(pr, 1); assert.equal(pr.decor.curtains, 1);
  assert.equal(P.setDecor(pr, 1), pr); assert.equal(P.setDecor(pr, 7), pr);
  assert.equal(P.readProgress(js(pr)).decor.curtains, 1);
  assert.equal(P.setDecor(pr, 0).decor.curtains, 0);
  assert.deepEqual([0, 1, 2].map(v => P.say('ru', 'curtains', {v})), ['Без занавесок', 'Льняные', 'Вышитые']);
  assert.equal(P.say('ru', 'table', {id: 'oak'}), 'Дубовый'); assert.equal(P.say('en', 'table', {id: 'oak'}), 'Oak');
});

/* ---------- прогресс версии 3 и перенос записи ---------- */
test('§15.1: прогресс версии 3 — следующий номер, попытки, тема, стол, декор, показанное', () => {
  const pr = P.newProgress();
  assert.equal(pr.v, 3); assert.equal(P.PROGRESS_V, 3);
  assert.deepEqual([pr.next, pr.tries, pr.theme, pr.table, pr.decor, pr.seen], [1, {}, 'auto', 'auto', {curtains: 0}, {ws: [], ch: [], st: 6}]);
  let q = win(pr, {n: 1, p: 10, stars: 3}).pr;
  assert.equal(q.next, 2);
  q = win(q, {n: 1, p: 20, stars: 3, mode: 'again'}).pr; assert.equal(q.next, 2);        /* повтор следующий номер не двигает */
  q = P.noteTry(P.noteTry(q, 2), 2); assert.deepEqual(q.tries, {2: 2});
  q = P.seeChapter(q, 0); assert.deepEqual(q.seen.ch, [0]); assert.equal(P.seeChapter(q, 0), q);
  assert.deepEqual(js(P.readProgress(js(q))), js(q));
  /* мусор в новых полях заменяется значениями по умолчанию, остальное цело */
  const bad = P.readProgress({...js(q), next: 'x', tries: {a: 1, 3: -2, 4: 2}, theme: 'neon', table: 7, decor: {curtains: 9}, seen: {ws: ['frame', 'frame', 5, 'нет'], ch: ['a', 1, 1]}});
  assert.deepEqual([bad.next, bad.tries, bad.theme, bad.table, bad.decor.curtains, bad.seen], [2, {4: 2}, 'auto', 'auto', 0, {ws: ['frame'], ch: [1]}]);
  assert.equal(P.readProgress({v: 4, hard: {}}), null);
});
test('§15.2, Q-17: перенос записи версии 2 — всё прежнее цело, следующее не придумывается, повтор безопасен', () => {
  const old = {v: 2, hard: {10: '2026-12-20', 15: '2026-12-21'}, best: {}, pts: 420, day: {d: '2026-12-22', p: 210}, days: 3, marks: {first: '2026-12-01', three: '2026-12-02'}, fresh: 1, last: {}, later: {x: 1}};
  for (let n = 1; n <= 17; n++) old.best[n] = {p: n === 9 ? 0 : 300 + n, s: 1 + n % 3, t: n === 9 ? 0 : 40 + n, d: n === 9 ? '' : '2026-12-20', h: n % 2};
  const raw = JSON.stringify(old), pr = P.migrateProgress(js(old), {lvl: 18});
  assert.equal(JSON.stringify(old), raw);                      /* прежняя запись не тронута */
  assert.equal(pr.v, 3);
  for (const k of ['hard', 'best', 'pts', 'day', 'days', 'marks', 'fresh']) assert.deepEqual(js(pr[k]), js(old[k]), k);
  assert.deepEqual(pr.later, {x: 1});                           /* незнакомые поля сохраняются */
  assert.equal(pr.next, 18); assert.deepEqual(pr.tries, {});    /* попытки прежних раскладов неизвестны */
  assert.ok(Object.values(pr.best).every(r => r.nr === undefined && r.v === undefined));
  assert.equal(P.sameProgress(js(old), pr), true);
  assert.equal(P.points(pr), P.points(P.readProgress(js(old)))); assert.equal(P.starsOf(pr), P.starsOf(P.readProgress(js(old))));
  /* повторный запуск: ничего не начисляется */
  const twice = P.migrateProgress(js(pr), {lvl: 18});
  assert.deepEqual(js(twice), js(pr));
  /* проверка ловит потерю: нет победы, другая печать, меньше очков */
  const lost = js(pr); delete lost.best[5]; assert.equal(P.sameProgress(js(old), lost), false);
  assert.equal(P.sameProgress(js(old), {...js(pr), hard: {10: '2026-12-20'}}), false);
  assert.equal(P.sameProgress(js(old), {...js(pr), pts: 1}), false);
  assert.equal(P.sameProgress(js(old), {...js(pr), v: 2}), false);
  /* чистый профиль и запись версии 1 (одни печати) */
  assert.equal(P.migrateProgress(null), null);
  const v1 = P.migrateProgress({v: 1, hard: {10: D}}, {lvl: 12});
  assert.equal(v1.next, 12); assert.equal(Object.keys(v1.best).length, 11); assert.equal(v1.hard[10], D);
  /* возврат без партии: следующий номер — первый непройденный */
  const idle = P.migrateProgress({v: 2, hard: {}, best: {1: {p: 5, s: 3, t: 9, d: D, h: 1}, 2: {p: 5, s: 3, t: 9, d: D, h: 1}}});
  assert.equal(idle.next, 3);
});
test('§15.2, Q-12: записи партий сборки cf0fbe8 открываются как были — та же позиция, полка и правила 3', () => {
  for (const name of ['main', 'again', 'hard']) {
    const {rec, key} = FIX[name], b = P.restoreGame(js(rec));
    assert.ok(b, name); assert.equal(b.c.rv, 3);
    assert.deepEqual(b.state.shelf, key.shelf); assert.equal(P.moves(b.state).length, key.moves);
    assert.ok(P.pairs(b.state).length > 0 || b.state.shelf.length < b.state.cap, name + ': ход продолжить нельзя');
    assert.equal(P.packGame(b.c, b.state).rv, 3);               /* запись после хода версию правил не меняет */
  }
});

/* ---------- перенос прогресса между устройствами ---------- */
const sample = () => {
  let pr = P.newProgress();
  for (let n = 1; n <= 17; n++) pr = win(pr, {n, p: 200 + n, stars: 1 + n % 3, r: n % 2}).pr;
  pr = P.setDecor(P.wsSee(pr, ['frame', 'lamp']), 2);
  pr = {...pr, hard: {10: D, 15: D}, pts: 300, day: {d: D, p: 300}, days: 2};
  const m = P.restoreGame(js(FIX.main.rec)), main = P.packGame(m.c, m.state);
  const panno = P.award(P.award(P.newPanno(), {id: 'a', mode: 'main', date: '2026-12-20', clean: true}).p, {id: 'b', mode: 'day', m: P.ORDER[1], date: '2026-12-21'}).p;
  return {pr, main, panno, set: {sound: 'off', time: 'on'}};
};
test('§15.3: экспорт версии 3 — прогресс, следующий номер, основная партия, панно, заказы, настройки; без лишнего', () => {
  const x = sample(), str = P.exportPack(x, D);
  assert.match(str, /^UZ3\.[A-Za-z0-9_-]+\.[a-z0-9]+$/);
  const r = P.exportRead(str);
  assert.equal(r.ok, true);
  assert.deepEqual(js(r.data.pr.best), js(x.pr.best)); assert.equal(r.data.pr.next, 18); assert.equal(r.data.pr.decor.curtains, 2); assert.deepEqual(r.data.pr.seen.ws, ['frame', 'lamp']);
  assert.deepEqual(js(r.data.main), js(x.main)); assert.equal(r.data.main.lvl, 18); assert.equal(r.data.main.rv, 3);
  assert.equal(r.data.panno.got.length, 2); assert.deepEqual(r.data.set, {sound: 'off', time: 'on'});
  assert.deepEqual(r.data.orders.best, {[D]: 300});
  /* в строке нет идентификатора игрока, групп, очередей и карточек последних побед */
  const inside = t => Buffer.from(t.split('.')[1], 'base64url').toString('latin1'), plain = inside(str);
  assert.deepEqual(Object.keys(JSON.parse(plain)).sort(), ['at', 'main', 'orders', 'panno', 'pr', 'set', 'v']);
  for (const k of ['uid', 'experiments', 'outbox', '"last"', '"fresh"']) assert.ok(!plain.includes(k), k);
  const leak = P.exportPack({...x, pr: {...x.pr, last: {main: {id: 'run-777'}}}, uid: 'u-123', exps: {a: 1}, outbox: [1]}, D);
  assert.ok(!inside(leak).includes('u-123') && !inside(leak).includes('run-777')); assert.equal(leak, str);
  /* та же строка при тех же данных */
  assert.equal(P.exportPack(sample(), D), str);
});
test('§15.3, Q-19: повреждённая строка, неизвестная версия и чужой текст ничего не дают', () => {
  const str = P.exportPack(sample(), D);
  for (const bad of ['', '   ', 'привет', 'UZ3.', 'UZ3.abc', str.slice(0, -1) + (str.endsWith('a') ? 'b' : 'a'), str.replace(/\.(.)/, (m, c) => '.' + (c === 'A' ? 'B' : 'A')), str.slice(0, 40), str + 'x', '{"v":7}', null, 5, {}]) {
    const r = P.exportRead(bad);
    assert.equal(r.ok, false, String(bad).slice(0, 30)); assert.ok(['bad', 'version'].includes(r.why));
  }
  assert.equal(P.exportRead(str.replace(/^UZ3/, 'UZ4')).why, 'version');
  assert.equal(P.exportRead(str.replace(/^UZ3/, 'UZ12')).why, 'version');
  assert.equal(P.exportRead('  ' + str + '\n').ok, true);       /* пробелы по краям от копирования не мешают */
  /* импорт повреждённой строки не меняет данные */
  const cur = sample(), was = JSON.stringify(cur), plan = P.importPlan(cur, str.slice(0, 50));
  assert.equal(plan.ok, false); assert.equal(JSON.stringify(cur), was);
});
test('§15.3, Q-19: в чистом профиле восстанавливаются ход, звёзды, панно и выбор декора; повторный импорт ничего не удваивает', () => {
  const x = sample(), str = P.exportPack(x, D), clean = {pr: P.newProgress(), main: null, panno: P.newPanno(), set: {}};
  const plan = P.importPlan(clean, str);
  assert.equal(plan.ok, true); assert.equal(plan.clean, true); assert.equal(plan.both, false);
  assert.deepEqual(plan.mine, {wins: 0, stars: 0, points: 0, rank: 0, next: 1, seals: 0, marks: 0, pieces: 0, days: 0, main: null});
  assert.equal(plan.theirs.wins, 17); assert.equal(plan.theirs.next, 18); assert.equal(plan.theirs.main, 18); assert.equal(plan.theirs.pieces, 2); assert.equal(plan.theirs.seals, 2);
  assert.equal(plan.theirs.stars, P.starsOf(x.pr)); assert.equal(plan.theirs.points, P.points(x.pr));
  const one = P.importApply(clean, plan.data);
  assert.deepEqual(js(one.pr.best), js(x.pr.best)); assert.equal(one.pr.next, 18); assert.equal(one.pr.decor.curtains, 2); assert.deepEqual(one.pr.hard, x.pr.hard); assert.equal(one.pr.pts, 300);
  assert.deepEqual(js(one.main), js(x.main)); assert.equal(one.panno.got.length, 2); assert.deepEqual(one.set, {sound: 'off', time: 'on'});
  const b = P.restoreGame(js(one.main)); assert.equal(b.c.lvl, 18); assert.equal(P.moves(b.state).length, FIX.main.key.moves);
  /* второй импорт той же строки */
  const two = P.importApply(one, P.importPlan(one, str).data);
  assert.deepEqual(js(two), js(one));
  assert.equal(P.points(two.pr), P.points(x.pr)); assert.equal(P.starsOf(two.pr), P.starsOf(x.pr));
  /* шаги мастерской, показанные на прежнем устройстве, второй раз не показываются */
  assert.deepEqual(P.wsFresh(two.pr, 2).map(q => q.id), ['walls', 'shelf', 'stove1']);
  /* шаги этапа 6, заработанные на прежнем устройстве до выхода их графики, здесь ещё не показаны: мастерская проявит их один раз вместе с остальными */
  assert.deepEqual(P.wsFresh(two.pr).map(q => q.id), ['walls', 'shelf', 'stove1', 'cloth', 'teapot', 'border']);
  /* без партии в строке: следующий непройденный номер */
  const idle = P.importApply(clean, P.exportRead(P.exportPack({...x, main: null}, D)).data);
  assert.equal(idle.main, null); assert.equal(idle.pr.next, 18);
});
test('§15.3: в непустом профиле — объединение: лучшие результаты, уникальные награды и даты; активная партия выбирается явно', () => {
  const theirs = sample(), str = P.exportPack(theirs, D);
  let pr = P.newProgress();
  for (let n = 1; n <= 20; n++) pr = win(pr, {n, p: n === 5 ? 999 : 100, stars: n === 6 ? 3 : 1, sec: n === 7 ? 5 : 90}).pr;
  pr = {...pr, hard: {10: '2026-12-01', 20: D}, pts: 250, day: {d: '2026-12-23', p: 250}, days: 5, marks: {...pr.marks, own: '2026-12-10'}};
  const mineMain = P.packGame({mode: 'main', id: 'mine', deck: 'level:1', sil: 0, lvl: 21, rv: 4}, P.pair(P.start(mk([0, 1, 1, 0], row(0, 2, 4, 6))), 0, 3));
  const cur = {pr: P.setDecor(pr, 1), main: {...mineMain, lvl: 21}, panno: P.newPanno(), set: {sound: 'on'}};
  const plan = P.importPlan(cur, str);
  assert.equal(plan.ok, true); assert.equal(plan.clean, false);
  assert.equal(plan.mine.wins, 20); assert.equal(plan.theirs.wins, 17);
  const m = P.importApply(cur, plan.data);
  assert.equal(Object.keys(m.pr.best).length, 20); assert.equal(m.pr.next, 21);
  assert.equal(m.pr.best[5].p, 999); assert.equal(m.pr.best[6].s, 3); assert.equal(m.pr.best[7].t, 5);
  assert.equal(m.pr.best[17].p, 217); assert.equal(m.pr.best[17].s, Math.max(1, theirs.pr.best[17].s));
  assert.deepEqual(m.pr.hard, {10: '2026-12-01', 15: D, 20: D});          /* печати обеих записей, дата — ранняя */
  assert.equal(m.pr.marks.own, '2026-12-10'); assert.equal(m.pr.marks.first, D);
  assert.equal(m.pr.pts, 550); assert.equal(m.pr.days, 5);               /* очки дня двух разных дат (23.12 — 250, 24.12 — 300) складываются по датам: проверка этапа 3, п. 5 */
  assert.equal(m.pr.decor.curtains, 1);                                  /* свой выбор декора остаётся */
  assert.deepEqual(m.pr.seen.ws, ['frame', 'lamp']);
  assert.equal(m.panno.got.length, 2); assert.deepEqual(m.set, {sound: 'on'});
  /* повторный импорт и импорт в обратном порядке дают то же */
  assert.deepEqual(js(P.importApply(m, plan.data)), js(m));
  /* моя партия дальше — остаётся она */
  assert.equal(m.main.id, 'mine');
});
test('§15.3: две активные партии — выбор показан явно; строка старого формата читается', () => {
  const theirs = sample(), str = P.exportPack(theirs, D);
  const mine = P.packGame({mode: 'main', id: 'mine', deck: 'level:1', sil: 0, lvl: 3, rv: 4}, P.pair(P.start(mk([0, 1, 1, 0], row(0, 2, 4, 6))), 0, 3));
  const cur = {pr: win(win(P.newProgress(), {n: 1, p: 10, stars: 3}).pr, {n: 2, p: 10, stars: 3}).pr, main: {...mine, lvl: 3}, panno: P.newPanno(), set: {}};
  const plan = P.importPlan(cur, str);
  assert.equal(plan.both, true); assert.equal(plan.mine.main, 3); assert.equal(plan.theirs.main, 18);
  assert.equal(P.importApply(cur, plan.data, {main: 'mine'}).main.id, 'mine');
  assert.equal(P.importApply(cur, plan.data, {main: 'theirs'}).main.lvl, 18);
  assert.equal(P.importApply(cur, plan.data).main.lvl, 18);              /* без выбора — та, что дальше */
  /* запись первой версии (одна партия без рекордов): открывается как ход на своём номере */
  const s = P.dealLevel ? null : null;
  const old = P.pack(4, P.start(P.dealMain(4, 'base')));
  const r = P.exportRead(JSON.stringify(old));
  assert.equal(r.ok, true); assert.equal(r.data.pr.next, 4); assert.equal(Object.keys(r.data.pr.best).length, 3); assert.equal(r.data.main.lvl, 4);
  assert.ok(P.restoreGame(js(r.data.main)));
});

/* ---------- личный итог ---------- */
test('TM-02: личный итог победы — время, лучший счёт и время; при первой победе — ближайшая цель', () => {
  const sc = P.score({...q4, ms: 61000, r: 1});
  const first = win(P.newProgress(), {n: 3, p: sc.total, stars: sc.stars, sec: sc.sec});
  const a = P.personal(first.pr, 3, {sc, prev: first.prev, best: first.pr.best[3]});
  assert.deepEqual([a.sec, a.score, a.first, a.best, a.was], [61, sc.total, true, {p: sc.total, t: 61}, null]);
  assert.deepEqual(a.goal, {goal: 'star', to: 3, miss: ['ret']});
  assert.equal(P.say('ru', 'goal', a.goal), 'Для трёх звёзд — без возвратов');
  /* повтор: свой прежний рекорд рядом; три звезды — цель дальше по списку */
  const sc2 = P.score({...q4, ms: 50000, ser: 4});
  const again = win(first.pr, {n: 3, p: sc2.total, stars: sc2.stars, sec: sc2.sec, mode: 'again'});
  const b = P.personal(again.pr, 3, {sc: sc2, prev: again.prev, best: again.pr.best[3]});
  assert.equal(b.first, false); assert.deepEqual(b.was, {p: sc.total, t: 61}); assert.equal(b.upP, true); assert.equal(b.upT, true); assert.deepEqual(b.best, {p: sc2.total, t: 50});
  assert.equal(b.goal.goal, 'panno'); assert.equal(b.goal.left, 9);
  assert.equal(P.say('ru', 'goal', b.goal), 'До панно «Первая мастерская» — 9 раскладов');
  /* панно главы собрано — цель по званию; восстановленный рекорд 0 очков — не «первая победа», но и не улучшение */
  let pr = P.newProgress(); for (let n = 1; n <= 10; n++) pr = win(pr, {n, p: 100, stars: 3}).pr;
  const g = P.nearGoal(pr, 10, P.score(q4));
  assert.equal(g.goal, 'rank'); assert.equal(g.r, 1); assert.equal(g.left, 500);
  const old = P.migrateProgress({v: 2, hard: {}, best: {}}, {lvl: 5}), w = win(old, {n: 3, p: 120, stars: 3, mode: 'again'});
  const c = P.personal(w.pr, 3, {sc: P.score(q4), prev: w.prev, best: w.pr.best[3]});
  assert.equal(c.first, false); assert.equal(c.upP, false); assert.equal(c.upT, false);
  for (const lang of ['ru', 'en']) for (const x of [a.goal, b.goal, g]) assert.ok(P.say(lang, 'goal', x).length > 5);
  assert.equal(P.say('en', 'goal', b.goal), '9 deals to the “First Workshop” panel');
  /* ничего о чужих результатах в данных нет */
  assert.ok(!/others|players|соперник|игроков/i.test(JSON.stringify(a) + JSON.stringify(b)));
});

test('WS-02, WS-06: вышла графика следующего этапа — заработанное раньше показывается итогом, новое потом — как обычно', () => {
  let pr = P.newProgress();
  assert.equal(P.wsCatch(pr), pr);                                    /* новый профиль догонять нечем */
  pr = {...pr, seen: {...pr.seen, st: 2}};                            /* игрок сборки, где вышла только графика этапа 2 */
  for (const n of [1, 2, 3, 11, 13]) pr = win(pr, {n, p: 100, stars: 1}).pr;
  assert.deepEqual(P.wsFresh(pr, 2).map(q => q.id), ['frame', 'lamp']);  /* графика этапа 6 тогда ещё не вышла: её шаги не показывались */
  pr = P.wsSee(pr, ['frame', 'lamp']);
  const later = P.wsCatch(pr, 6);
  assert.deepEqual(later.seen.ws, ['frame', 'lamp', 'cloth', 'teapot']); assert.equal(later.seen.st, 6);
  assert.deepEqual(P.wsFresh(later, 6), []); assert.equal(P.wsCatch(later, 6), later);
  const next = win(later, {n: 15, p: 100, stars: 1}).pr;
  assert.deepEqual(P.wsFresh(next, 6).map(q => q.id), ['border']);
  /* шаг, заработанный и ещё не показанный до выхода этапа, остаётся новым */
  const due = P.wsCatch(win({...P.newProgress(), seen: {ws: [], ch: [], st: 2}}, {n: 1, p: 100, stars: 3}).pr, 6);
  assert.deepEqual(P.wsFresh(due, 6).map(q => q.id), ['frame']);
  /* запись прежней версии: перенос ставит отметку этапа, записи без неё догоняются при запуске */
  assert.equal(P.migrateProgress({v: 2, hard: {}, best: {1: {p: 5, s: 1, t: 9, d: '2026-12-01', h: 0}}}).seen.st, P.WS_STAGE);
  assert.equal(P.readProgress(js(later)).seen.st, 6); assert.equal(P.readProgress({...js(later), seen: {ws: [], ch: [], st: 'x'}}).seen.st, undefined);
});
