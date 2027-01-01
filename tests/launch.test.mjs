/* Подготовка к площадкам: язык, показы, помощь за видео, облачная запись, воронка событий и связь игры со слоем площадки. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PURE as P} from './pure.mjs';

const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('язык: адрес, затем выбор игрока, затем площадка, затем основной язык браузера; pt и pt-BR — португальский, остальное нерусское — английский', () => {
  for (const nav of ['pt-BR', 'pt', 'pt-PT']) assert.equal(P.langOf({nav: [nav]}), 'pt', 'браузер ' + nav);
  for (const nav of ['de', 'es-ES', 'fr', 'tr', 'zh-CN', 'en-US', 'ja', '']) assert.equal(P.langOf({nav: [nav]}), 'en', 'браузер ' + nav);
  for (const nav of ['ru', 'ru-RU', 'be', 'kk-KZ', 'uk', 'uz']) assert.equal(P.langOf({nav: [nav]}), 'ru', 'браузер ' + nav);
  assert.equal(P.langOf({nav: ['en-US', 'ru']}), 'en', 'решает основной язык браузера');
  assert.equal(P.langOf({nav: 'de-DE'}), 'en'); assert.equal(P.langOf({}), 'en'); assert.equal(P.langOf(), 'en');
  /* площадка: правило Яндекс Игр — русский для ru, be, kk, uk, uz; у VK те же языки приходят ещё как ua и kz */
  for (const sdk of ['ru', 'be', 'kk', 'uk', 'uz', 'ua', 'kz']) assert.equal(P.langOf({sdk, nav: ['en']}), 'ru', 'площадка ' + sdk);
  for (const sdk of ['pt', 'pt-BR']) assert.equal(P.langOf({sdk, nav: ['ru']}), 'pt', 'площадка ' + sdk);
  for (const sdk of ['en', 'tr', 'es', 'de']) assert.equal(P.langOf({sdk, nav: ['ru']}), 'en', 'площадка ' + sdk);
  assert.equal(P.langOf({saved: 'en', sdk: 'ru', nav: ['ru']}), 'en', 'выбор в «Настройках» главнее площадки');
  assert.equal(P.langOf({saved: 'pt', sdk: 'en', nav: ['en']}), 'pt', 'выбор португальского в «Настройках»');
  assert.equal(P.langOf({url: 'ru', saved: 'en', sdk: 'en'}), 'ru', 'адрес главнее выбора');
  assert.equal(P.langOf({url: 'pt', saved: 'en', sdk: 'en'}), 'pt', 'адрес pt');
  assert.equal(P.langOf({url: 'de', saved: 'xx', sdk: 'tr'}), 'en', 'непонятные значения адреса и записи не принимаются');
});

test('язык: выбор в «Настройках» есть на обоих языках, подсказка о полке на №2 — слово в слово', () => {
  assert.equal(P.TXT.ru.shelf2, 'Если нужная плитка закрыта, отложите светлую на полку — потом соберёте пару.');
  assert.equal(P.TXT.en.shelf2, 'If a tile is blocked, park a light tile on the shelf to match it later.');
  for (const l of ['ru', 'en', 'pt']) for (const k of ['setLang', 'moreAd', 'hintAd', 'shuffleAd', 'adNote', 'bonusAd', 'adSkip', 'adFree', 'adLate', 'adWait', 'cloudOn', 'setBuy']) assert.ok(typeof P.TXT[l][k] === 'string' && P.TXT[l][k].length > 3, l + '.' + k);
  assert.match(P.TXT.ru.moreAd, /за видео/); assert.match(P.TXT.ru.adNote, /короткий рекламный ролик/); assert.match(P.TXT.en.adNote, /short video ad/);
  assert.match(src, /data-scr="lang" data-v="\$\{l\}"|data-scr="lang"/, 'кнопки языка в настройках');
});

test('значок страницы встроен: запроса за favicon.ico нет', () => {
  const m = src.match(/<link rel="icon" href="(data:image\/svg\+xml,[^"]+)">/);
  assert.ok(m, 'в index.html нет встроенного значка');
  const svg = decodeURIComponent(m[1].slice('data:image/svg+xml,'.length));
  assert.match(svg, /^<svg xmlns='http:\/\/www\.w3\.org\/2000\/svg'[\s\S]*<\/svg>$/);
});

test('показ между раскладами: никогда на №1–2, не раньше 180 с от начала сеанса и от прошлого показа, не раньше 60 с после видео', () => {
  const T = 1e9, ok = {on: true, n: 3, mode: 'main', start: T - 180000, last: 0, rewarded: 0};
  assert.equal(P.AD_GAP, 180000); assert.equal(P.AD_AFTER_REWARD, 60000); assert.equal(P.AD_FREE_LEVELS, 2);
  assert.equal(P.adGate(ok, T), true);
  for (const n of [1, 2]) assert.equal(P.adGate({...ok, n, start: 0}, T), false, '№' + n);
  assert.equal(P.adGate({...ok, start: T - 179999}, T), false, 'сеанс моложе 180 с');
  assert.equal(P.adGate({...ok, start: 0, last: T - 179999}, T), false, 'прошлый показ меньше 180 с назад');
  assert.equal(P.adGate({...ok, start: 0, last: T - 180000}, T), true);
  assert.equal(P.adGate({...ok, start: 0, rewarded: T - 59999}, T), false, 'видео досмотрено меньше 60 с назад');
  assert.equal(P.adGate({...ok, start: 0, rewarded: T - 60000}, T), true);
  assert.equal(P.adGate({...ok, on: false}, T), false, 'вне площадки показа нет');
  assert.equal(P.adGate({...ok, noAds: true}, T), false, 'покупка отключает показ');
  assert.equal(P.adGate({...ok, mode: 'train'}, T), false, 'в примере показа нет');
  assert.equal(P.adGate({...ok, n: 0, mode: 'day'}, T), false, 'у заказа дня номера нет: перед ним показа нет');
  assert.equal(P.adGate(null, T), false);
});

test('помощь за видео: на №1–2 бесплатно; место — первое в игре бесплатно; подсказка и перемешивание — по одному на расклад', () => {
  const q = o => P.adNeed({on: true, n: 3, mode: 'main', ...o});
  for (const kind of ['slot', 'hint', 'shuffle']) for (const n of [1, 2]) assert.equal(q({kind, n, used: 9}), false, kind + ' на №' + n);
  assert.equal(q({kind: 'slot', known: false}), false, 'первое открытие места в игре — учебное, бесплатно');
  assert.equal(q({kind: 'slot', known: true}), true);
  for (const kind of ['hint', 'shuffle']) {
    assert.equal(q({kind, used: 0}), false, 'первая в раскладе бесплатна');
    assert.equal(q({kind, used: 1}), true, 'вторая — за видео');
    assert.equal(q({kind, used: 2, paid: 1}), true, 'каждая следующая — тоже');
    assert.equal(q({kind, used: 1, limited: true}), false, 'помощь с запасом по правилам расклада видео не закрывается');
  }
  assert.equal(q({kind: 'undo', used: 9}), false, 'отмена хода бесплатна всегда');
  assert.equal(P.adNeed({on: false, kind: 'slot', n: 9, mode: 'main'}), false, 'вне площадки видео нет');
  assert.equal(q({kind: 'slot', mode: 'train'}), false); assert.equal(q({kind: 'hint', n: 0, mode: 'day', used: 3}), false, 'в заказе дня помощь не за видео');
  assert.equal(P.adNeed(), false);
});

test('облачная запись: собирается, читается и объединяется по лучшему — расклады, звёзды, награды, панно', () => {
  const np = P.newProgress(), panno = n => ({v: 1, got: Array.from({length: n}, (_, i) => ({m: 17 + i, date: '2026-12-' + (20 + i)})), days: {}, wins: {}});
  const here = {pr: {...np, best: {1: {s: 3, p: 100}, 2: {s: 2, p: 90}}, next: 3, marks: {first: '2026-12-30'}}, main: null, panno: panno(1), orders: P.newOrders(), set: {}};
  const there = {pr: {...np, best: {1: {s: 2, p: 120}, 2: {s: 3, p: 80}, 3: {s: 1, p: 50}}, next: 4, marks: {ideal: '2026-12-31'}}, main: null, panno: panno(2), orders: P.newOrders(), set: {}};
  const rec = JSON.parse(JSON.stringify(P.cloudPack(there, 123, {noAds: true})));
  assert.equal(rec.v, P.CLOUD_V); assert.equal(rec.ts, 123); assert.equal(rec.noAds, 1);
  assert.equal(P.cloudPack(there, 1).noAds, undefined, 'без покупки поля нет');
  const r = P.cloudRead(rec);
  assert.equal(r.noAds, true); assert.equal(r.ts, 123);
  for (const [a, b] of [[here, r.data], [r.data, here]]) {
    const m = P.importApply(a, b);
    assert.equal(m.pr.next, 4, 'дальний расклад'); assert.deepEqual([1, 2, 3].map(n => m.pr.best[n].s), [3, 3, 1], 'лучшие звёзды по каждому раскладу');
    assert.equal(m.pr.best[1].p, 120, 'лучший счёт'); assert.deepEqual(Object.keys(m.pr.marks).sort(), ['first', 'ideal'], 'награды обеих записей');
    assert.equal(m.panno.got.length, 2, 'панно не теряет узоры');
  }
  const twice = P.importApply(P.importApply(here, r.data), r.data);
  assert.deepEqual(P.exportObj(twice), P.exportObj(P.importApply(here, r.data)), 'повторное объединение ничего не меняет');
});

test('облачная запись: мусор не читается, запись более новой игры узнаётся и не затирается', () => {
  for (const bad of [null, undefined, 7, 'x', [], {}, {v: 0}, {v: 'a'}, {v: 1}, {v: 1, d: 'мусор'}, {v: 1, ts: 'нет', d: {v: 3, pr: 'много'}}]) assert.equal(P.cloudRead(bad), null, JSON.stringify(bad));
  assert.deepEqual(P.cloudRead({v: P.CLOUD_V + 1, d: {}}), {newer: true});
  assert.deepEqual(P.cloudRead({v: 1, d: {v: 4}}), {newer: true});
  const ok = P.cloudRead(P.cloudPack({pr: P.newProgress(), main: null, panno: null, orders: P.newOrders(), set: {}}, NaN));
  assert.equal(ok.ts, 0); assert.equal(ok.noAds, false);
});

test('воронка: в буфер идут только свои события, буфер не растёт без предела', () => {
  assert.deepEqual(P.FUNNEL, ['game_start', 'level_start', 'level_win', 'dead_end', 'ad_interstitial', 'ad_rewarded', 'workshop_upgrade']);
  let l = P.funnelAdd('мусор', {e: 'game_start', t: 1});
  assert.deepEqual(l, [{e: 'game_start', t: 1}]);
  assert.equal(P.funnelAdd(l, {e: 'чужое'}), l, 'чужое событие не пишется');
  l = P.funnelAdd([...l, null, {e: 'чужое'}, 5], {e: 'level_win', n: 3, stars: 3});
  assert.deepEqual(l.map(q => q.e), ['game_start', 'level_win'], 'мусор из прежней записи вычищается');
  for (let i = 0; i < 500; i++) l = P.funnelAdd(l, {e: 'level_start', n: i});
  assert.equal(l.length, 400, 'не больше 400 событий');
  /* все семь событий действительно пишутся игрой */
  for (const e of ["'level_start'", "'level_win'", "'dead_end'", "'workshop_upgrade'", "'ad_interstitial'", "'ad_rewarded'", "'game_start'"]) assert.ok(src.includes('add(' + e) || src.includes('put(' + e), 'событие ' + e + ' нигде не пишется');
  assert.match(src, /hints: x\.hints \|\| 0, shuffles: x\.shuffles \|\| 0, shelf_used:/, 'поля победы');
});

test('слой площадки: заглушка вне площадки отвечает на те же вызовы, что настоящий слой', () => {
  const stub = src.match(/\nlet PF = \{([^\n]*)\};\n\/\*<pf>\*\//);
  assert.ok(stub, 'нет заглушки слоя площадки перед блоком pf');
  const keys = t => [...t.matchAll(/(?:^|[,{])\s*(?:get\s+)?([a-zA-Z]+)\s*(?=[:(])/g)].map(m => m[1]);
  const mine = new Set(keys(stub[1]));
  const from = src.indexOf('\nPF = (() => {'), layer = src.slice(from, src.indexOf('/*</pf>*/', from));
  assert.ok(layer.length > 2000, 'не найден настоящий слой площадки');
  /* вне блоков площадки (в странице для сети) игра обращается только к тому, что есть в заглушке */
  const web = src.replace(/\/\*<(debug|pf)>\*\/[\s\S]*?\/\*<\/\1>\*\//g, '');
  const used = new Set([...web.matchAll(/\bPF\.([a-zA-Z]+)/g)].map(m => m[1]));
  assert.ok(used.has('on') && used.has('here') && used.size >= 5);
  for (const k of used) assert.ok(mine.has(k), 'игра вне площадки зовёт PF.' + k + ', а в заглушке его нет');
  for (const k of ['init', 'ready', 'play', 'fullscreen', 'rewarded', 'push', 'lock', 'onPause', 'shop', 'buy']) assert.ok(new RegExp('\\b' + k + '\\b').test(layer), 'вызов ' + k);
  /* заглушки помощи за видео, показов и облака: вне площадки всё бесплатно и ничего не уходит */
  for (const k of ['needAd', 'adMarks', 'helpVideo', 'between', 'noAds', 'cloudPush', 'bonusAdNote']) assert.ok(new RegExp('\\b' + k + ' = ').test(web), 'нет заглушки ' + k);
  /* заглушка молчит: запуск сразу отдаёт «площадки нет», показы отвечают отказом */
  const PF = new Function('return {' + stub[1] + '}')();
  assert.equal(PF.on, false); assert.equal(PF.here, false); assert.equal(PF.pending, false);
  PF.play(true); PF.ready();
  return PF.init().then(r => assert.deepEqual(r, {cloud: null}));
});

test('слой площадки: вызовы SDK на месте', () => {
  for (const q of ['window.YaGames', 'Y.init()', 'getPlayer({ scopes: false })', 'LoadingAPI', 'GameplayAPI', 'showFullscreenAdv', 'showRewardedVideo', "'game_api_pause'", "'game_api_resume'", 'environment.i18n.lang', 'setData(', 'getData()', 'getPayments', 'WAIT = 4000'])
    assert.ok(src.includes(q), 'в слое площадки нет ' + q);
  /* при скрытии вкладки запись уходит срочно (второй аргумент): без паузы между записями */
  assert.match(src, /function syncPlay\(\) \{ if \(PF\.on \|\| PF\.pending\) PF\.play\(acted &&/, 'GameplayAPI.start ждёт первого действия игрока');
  assert.match(src, /visibilitychange', \(\) => \{ if \(document\.hidden\) cloudPush\(true, true\)/, 'срочная запись в облако при сворачивании');
  assert.match(src, /addEventListener\('pagehide', \(\) => cloudPush\(true, true\)\)/, 'срочная запись в облако при уходе со страницы');
});

test('сетевой код игры стоит в блоках web: сборки площадок вырезают его целиком', () => {
  const rest = src.replace(/\/\*<web>\*\/[\s\S]*?\/\*<\/web>\*\//g, '').replace(/\/\*<debug>\*\/[\s\S]*?\/\*<\/debug>\*\//g, '').replace(/\/\*<ym>\*\/[\s\S]*?\/\*<\/ym>\*\//g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const re of [/offers\.json/, /rate\.js/, /\bfetch\s*\(/, /XMLHttpRequest|sendBeacon|WebSocket|EventSource/]) assert.ok(!re.test(rest), 'вне блоков web остался ' + re);
  const urls = (rest.match(/https?:\/\/[^\s'"`)<]+/g) || []).filter(u => u !== 'http://www.w3.org/2000/svg');
  assert.deepEqual(urls, [], 'внешние адреса в коде игры');
});

test('бесплатная помощь считается на расклад: по одному раскладу на режим, режимы друг друга не стирают', () => {
  assert.deepEqual(P.helpUsed(undefined, 'tries', 6), {h: 0, f: 0});
  assert.deepEqual(P.helpUsed('6|1|0', 'tries', 6), {h: 0, f: 0}, 'запись не того вида читается как пустая');
  let m = P.helpAdd(null, 'tries', 6, 1, 0);
  assert.deepEqual(m, {tries: '6|1|0'});
  m = P.helpAdd(m, 'tries', 6, 0, 2); assert.deepEqual(P.helpUsed(m, 'tries', 6), {h: 1, f: 2}, 'вторая попытка добавляется к первой');
  /* заказ дня и повтор расклада пишут рядом и счёт кампании не трогают */
  m = P.helpAdd(m, 'triesDay', '2026-12-31', 1, 1); m = P.helpAdd(m, 'triesAgain', 6, 3, 0);
  assert.deepEqual(P.helpUsed(m, 'tries', 6), {h: 1, f: 2}); assert.deepEqual(P.helpUsed(m, 'triesDay', '2026-12-31'), {h: 1, f: 1}); assert.deepEqual(P.helpUsed(m, 'triesAgain', 6), {h: 3, f: 0});
  /* другой номер в том же режиме — новый расклад: счёт с нуля и прежний номер забыт */
  assert.deepEqual(P.helpUsed(m, 'tries', 7), {h: 0, f: 0}); assert.deepEqual(P.helpAdd(m, 'tries', 7, 1, 0).tries, '7|1|0');
  /* победа стирает только свой режим */
  const d = P.helpDone(m, 'triesDay'); assert.deepEqual(Object.keys(d).sort(), ['tries', 'triesAgain']); assert.deepEqual(P.helpUsed(d, 'tries', 6), {h: 1, f: 2});
  assert.deepEqual(P.helpAdd(m, 'tries', 6, -5, NaN).tries, '6|1|2', 'мусор в числах не уменьшает счёт');
});
