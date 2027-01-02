import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {PURE as P} from './pure.mjs';
import {MIRRORS, STUB, ids, loader} from '../tools/build-gamepush.mjs';

globalThis.__shimTest = true;
await import('../tools/sdk-gamepush.js');
await import('../tools/mock-gamepush.js');
const make = globalThis.__gamepushShim, fake = globalThis.__gamepushMock;
const root = fileURLToPath(new URL('..', import.meta.url));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const read = f => readFileSync(root + f, 'utf8');
const zipList = f => execFileSync('unzip', ['-Z1', root + f], {encoding: 'utf8'}).trim().split('\n').filter(x => !x.endsWith('/')).sort();
const ws = readdirSync(root + 'ws').filter(f => f.endsWith('.webp')).map(f => 'ws/' + f);
const FILES = ['icon-192.png', 'index.html', ...ws].sort();
const FULL = 'showFullscreenAdv', REW = 'showRewardedVideo';
const build = (args = [], env = {}) => spawnSync('node', ['tools/build-gamepush.mjs', ...args],
  {cwd: root, encoding: 'utf8', env: {...process.env, GAMEPUSH_PROJECT_ID: '', GAMEPUSH_PUBLIC_TOKEN: '', ...env}});

function page(o = {}) {
  const win = Object.assign(new EventTarget(), {location: {hostname: o.host || 'games.example', ancestorOrigins: o.ancestors || []}});
  const doc = Object.assign(new EventTarget(), {hidden: false, referrer: o.referrer || '', getElementById: () => null});
  return {win, doc};
}
async function boot(o = {}, opt = {}) {
  const mock = fake({time: 30, ...o}), {win, doc} = page(o), ev = [], sounds = [];
  win.addEventListener('uzorello:mute', e => { sounds.push(e.detail); ev.push(e.detail.on ? 'mute' : 'unmute'); });
  const shim = make({win, doc, init: 200, ready: 100, sync: 40, wait: 200, limit: 300, hang: 30, after: 0, tail: 60, ...opt});
  shim.arrive(mock.gp);
  const sdk = await shim.init();
  sdk.on('game_api_pause', () => ev.push('pause'));
  sdk.on('game_api_resume', () => ev.push('resume'));
  return {mock, win, doc, sdk, shim, ev, sounds, log: mock.log, gp: mock.gp, fields: mock.fields, play: sdk.features.GameplayAPI};
}
const show = (sdk, kind, ev = []) => new Promise(res => {
  sdk.adv[kind]({callbacks: {
    onOpen() { ev.push('open'); }, onRewarded() { ev.push('rewarded'); },
    onError() { ev.push('error'); }, onClose(shown) { ev.push('close:' + shown); res(ev); }
  }});
});
const shows = g => g.log.filter(x => x.startsWith('show:'));

test('GamePush: SDK принят, gameStart после загрузки, gameplayStart и gameplayStop без повторов', async () => {
  const g = await boot();
  assert.deepEqual(g.log, []);
  g.sdk.features.LoadingAPI.ready();
  g.play.start(); g.play.start(); g.play.stop(); g.play.stop(); g.play.start();
  assert.deepEqual(g.log, ['gameStart', 'gameplayStart', 'gameplayStop', 'gameplayStart']);
  assert.equal(g.sdk.uzorello.adGap, undefined);
  assert.equal(g.sdk.uzorello.ads, undefined);
  const real = make(page());
  real.arrive(fake().gp);
  assert.deepEqual((await real.init()).uzorello.wait, {full: 20000, rew: 30000}, 'игра ждёт открытия рекламы дольше обычного');
});

test('GamePush: SDK пришёл раньше или позже init, второй вызов onGPInit ничего не меняет', async () => {
  const mock = fake(), {win, doc} = page(), shim = make({win, doc, init: 200});
  const p = shim.init();
  await sleep(50);
  shim.arrive(mock.gp); shim.arrive(fake().gp);
  const sdk = await p;
  assert.equal(await shim.init(), sdk);
  sdk.features.LoadingAPI.ready();
  assert.deepEqual(mock.log, ['gameStart']);
});

test('GamePush: SDK заблокирован или молчит, запуск получает отказ по сроку и игра идёт без площадки', async () => {
  const {win, doc} = page(), shim = make({win, doc, init: 60});
  const t = Date.now();
  await assert.rejects(shim.init(), /timeout/);
  assert.ok(Date.now() - t < 500);
  shim.arrive(fake().gp);
  await assert.rejects(shim.init());
  const empty = make({win, doc, init: 60});
  empty.arrive(null);
  await assert.rejects(empty.init(), /timeout/);
});

test('GamePush: реклама между раскладами показана, пауза на время показа, следующий показ возможен', async () => {
  const g = await boot();
  assert.deepEqual(await show(g.sdk, FULL), ['open', 'close:true']);
  assert.deepEqual(g.ev, ['pause', 'mute', 'unmute', 'resume']);
  assert.deepEqual(await show(g.sdk, FULL), ['open', 'close:true']);
  assert.deepEqual(shows(g), ['show:fullscreen', 'show:fullscreen']);
});

test('GamePush: showFullscreen без значения считается показом только после события начала', async () => {
  const g = await boot({result: undefined});
  assert.deepEqual(await show(g.sdk, FULL), ['open', 'close:true']);
  const quiet = await boot();
  quiet.gp.ads.showFullscreen = async () => undefined;
  assert.deepEqual(await show(quiet.sdk, FULL), ['error', 'close:false']);
});

test('GamePush: реклама пропущена, отклонена или недоступна: отказ без паузы, игра продолжается', async () => {
  for (const ads of ['nofill', 'reject']) {
    const g = await boot({ads});
    assert.deepEqual(await show(g.sdk, FULL), ['error', 'close:false'], ads);
    assert.deepEqual(g.ev, [], ads);
  }
  const none = await boot({ads: 'none'});
  assert.deepEqual(await show(none.sdk, FULL), ['error', 'close:false']);
  assert.deepEqual(await show(none.sdk, REW), ['error', 'close:false']);
  assert.deepEqual(shows(none), [], 'без isFullscreenAvailable и isRewardedAvailable показ не запрашивается');
  const thrown = await boot();
  thrown.gp.ads.showFullscreen = () => { throw new Error('x'); };
  assert.deepEqual(await show(thrown.sdk, FULL), ['error', 'close:false']);
  const closed = await boot({ads: 'closed'});
  assert.deepEqual(await show(closed.sdk, FULL), ['open', 'close:true'], 'закрытая раньше времени реклама между раскладами всё равно была показана');
});

test('GamePush: площадка молчит: показ закрывается по сроку, поздний ответ ничего не даёт', async () => {
  const g = await boot({ads: 'hang'});
  const t = Date.now();
  assert.deepEqual(await show(g.sdk, REW), ['error', 'close:false']);
  assert.ok(Date.now() - t >= 190 && Date.now() - t < 1000);
  assert.deepEqual(g.ev, []);
  let late;
  g.gp.ads.showRewardedVideo = () => new Promise(res => { late = res; });
  const ev = [], p = show(g.sdk, REW, ev);
  await p;
  late(true);
  await sleep(20);
  assert.deepEqual(ev, ['error', 'close:false'], 'награды за опоздавший ответ нет');
});

test('GamePush: ролик досмотрен: награда один раз и только при true', async () => {
  const g = await boot();
  assert.deepEqual(await show(g.sdk, REW), ['open', 'rewarded', 'close:true']);
  for (const result of [false, undefined, 1, 'true', {success: true}]) {
    const x = await boot({result});
    assert.deepEqual(await show(x.sdk, REW), ['open', 'close:false'], String(result));
  }
  const closed = await boot({ads: 'closed'});
  assert.deepEqual(await show(closed.sdk, REW), ['open', 'close:false'], 'закрыт раньше времени: открывался, награды нет');
  for (const ads of ['nofill', 'reject']) assert.deepEqual(await show((await boot({ads})).sdk, REW), ['error', 'close:false'], ads);
});

test('GamePush: повторные события и ответы не дают второй награды', async () => {
  const g = await boot();
  let done;
  g.gp.ads.showRewardedVideo = () => new Promise(res => { done = res; });
  const ev = [], p = show(g.sdk, REW, ev);
  g.mock.ad('rewarded:start'); g.mock.ad('start'); g.mock.ad('rewarded:start');
  done(true); done(true);
  await p;
  g.mock.ad('rewarded:close', true); g.mock.ad('close', true);
  await sleep(20);
  assert.deepEqual(ev, ['open', 'rewarded', 'close:true']);
});

test('GamePush: показ закрылся, а ответа нет: игра отпускается, награды нет, следующий показ возможен', async () => {
  const g = await boot();
  g.gp.ads.showRewardedVideo = () => new Promise(() => {});
  const ev = [], p = show(g.sdk, REW, ev);
  g.mock.ad('rewarded:start'); g.mock.ad('rewarded:close', true); g.mock.ad('close', true);
  assert.deepEqual(await p, ['open', 'close:false']);
  g.gp.ads.showFullscreen = () => new Promise(() => {});
  const full = show(g.sdk, FULL);
  g.mock.ad('fullscreen:start');
  assert.deepEqual(await full, ['open', 'close:true'], 'событие закрытия потерялось: показ закрывается по пределу');
  assert.deepEqual(g.ev.filter(x => x === 'pause').length, g.ev.filter(x => x === 'resume').length);
  const rest = await boot();
  assert.deepEqual(await show(rest.sdk, REW), ['open', 'rewarded', 'close:true']);
});

test('GamePush: второй показ поверх первого получает отказ, первый не страдает', async () => {
  const g = await boot({time: 80});
  const first = show(g.sdk, REW);
  await sleep(40);
  assert.deepEqual(await show(g.sdk, FULL), ['error', 'close:false']);
  assert.deepEqual(await show(g.sdk, REW), ['error', 'close:false']);
  assert.deepEqual(await first, ['open', 'rewarded', 'close:true']);
  assert.deepEqual(shows(g), ['show:rewarded']);
});

test('GamePush: сразу после ролика или другой рекламы реклама между раскладами не запрашивается', async () => {
  const g = await boot({}, {after: 150});
  assert.deepEqual(await show(g.sdk, REW), ['open', 'rewarded', 'close:true']);
  assert.deepEqual(await show(g.sdk, FULL), ['error', 'close:false']);
  assert.deepEqual(shows(g), ['show:rewarded']);
  await sleep(160);
  assert.deepEqual(await show(g.sdk, FULL), ['open', 'close:true']);
  assert.deepEqual(await show(g.sdk, REW), ['open', 'rewarded', 'close:true'], 'ролик по кнопке игрока доступен всегда');
  const early = await boot({ads: 'closed'}, {after: 150});
  assert.deepEqual(await show(early.sdk, REW), ['open', 'close:false']);
  assert.deepEqual(await show(early.sdk, FULL), ['error', 'close:false'], 'и после ролика, закрытого раньше времени');
});

test('GamePush: частоту показов держит игра: не раньше №3, не чаще раза в 180 с (правило OK) и не сразу после ролика', async () => {
  const g = await boot({type: 'OK'}), T = 10 * P.AD_GAP;
  assert.equal(g.sdk.uzorello.adGap, undefined);
  const s = {on: true, noAds: false, mode: 'main', n: 3, start: 0, last: 0, rewarded: 0};
  assert.equal(P.AD_GAP, 180000);
  assert.equal(P.adGate(s, T), true);
  for (const n of [1, 2]) assert.equal(P.adGate({...s, n}, T), false);
  assert.equal(P.adGate({...s, last: T - P.AD_GAP + 1}, T), false);
  assert.equal(P.adGate({...s, last: T - P.AD_GAP}, T), true);
  assert.equal(P.adGate({...s, start: T - 1000}, T), false);
  assert.equal(P.adGate({...s, rewarded: T - 1000}, T), false);
  assert.equal(P.adGate({...s, mode: 'train'}, T), false);
});

test('GamePush: пауза и продолжение площадки не зависят от повторов', async () => {
  const g = await boot();
  g.mock.emit('pause'); g.mock.emit('pause');
  g.mock.emit('resume'); g.mock.emit('resume');
  assert.deepEqual(g.ev, ['pause', 'resume']);
});

test('GamePush: реклама самой площадки ставит паузу; потерянное закрытие не оставляет её навсегда', async () => {
  const g = await boot();
  g.mock.ad('fullscreen:start'); g.mock.emit('pause'); g.mock.ad('fullscreen:start');
  assert.deepEqual(g.ev, ['pause']);
  g.mock.ad('fullscreen:close', true);
  assert.deepEqual(g.ev, ['pause'], 'пауза площадки ещё не снята');
  g.mock.emit('resume'); g.mock.ad('close', true);
  assert.deepEqual(g.ev, ['pause', 'resume']);
  g.mock.ad('start');
  assert.deepEqual(g.ev, ['pause', 'resume'], 'start без своего запроса относится к другому формату');
  g.mock.ad('rewarded:start');
  await sleep(250);
  assert.deepEqual(g.ev, ['pause', 'resume', 'pause']);
  await sleep(120);
  assert.deepEqual(g.ev, ['pause', 'resume', 'pause', 'resume']);
});

test('GamePush: пока реклама на экране, ввод в игру закрыт, а окно рекламы остаётся живым', async () => {
  const g = await boot();
  let taps = 0;
  g.win.addEventListener('pointerdown', () => { taps++; });
  const inside = {}, outside = {};
  g.doc.getElementById = () => ({contains: n => n === inside});
  const tap = target => { const e = new Event('pointerdown', {cancelable: true}); Object.defineProperty(e, 'target', {value: target}); g.win.dispatchEvent(e); return e.defaultPrevented; };
  assert.equal(tap(inside), false); assert.equal(taps, 1);
  g.mock.ad('fullscreen:start');
  assert.equal(tap(inside), true); assert.equal(taps, 1);
  assert.equal(tap(outside), false); assert.equal(taps, 2);
  g.mock.ad('fullscreen:close', true);
  assert.equal(tap(inside), false); assert.equal(taps, 3);
});

test('GamePush: resume не пришёл, а SDK паузу уже не показывает: игра отпускается; скрытая вкладка остаётся на паузе', async () => {
  const g = await boot();
  g.gp.isPaused = true;
  g.gp.on.call(null, 'x', () => {});
  g.mock.emit('pause');
  g.doc.hidden = true;
  g.mock.ad('close', false);
  await sleep(80);
  assert.deepEqual(g.ev, ['pause']);
  g.doc.hidden = false; g.gp.isPaused = true;
  g.doc.dispatchEvent(new Event('visibilitychange'));
  await sleep(80);
  assert.deepEqual(g.ev, ['pause'], 'SDK ещё держит паузу');
  g.gp.isPaused = false;
  g.doc.dispatchEvent(new Event('visibilitychange'));
  await sleep(80);
  assert.deepEqual(g.ev, ['pause', 'resume']);
});

test('GamePush: SDK держит паузу дольше секунды после рекламы и снимает её без события: игра всё равно отпускается', async () => {
  const g = await boot();
  g.mock.emit('pause');
  g.mock.ad('close', false);
  await sleep(100);
  assert.deepEqual(g.ev, ['pause']);
  g.gp.isPaused = false;
  await sleep(80);
  assert.deepEqual(g.ev, ['pause', 'resume']);
});

test('GamePush: потерянное событие звука исправляется по состоянию gp.sounds после рекламы', async () => {
  const g = await boot();
  g.mock.sound('mute');
  g.gp.sounds.isMuted = false;
  g.mock.ad('fullscreen:close', true);
  await sleep(80);
  assert.deepEqual(g.sounds.at(-1), {on: false});
});

test('GamePush: пауза началась до подписки игры: игра узнаёт о ней', async () => {
  const mock = fake(), {win, doc} = page(), shim = make({win, doc, hang: 5000});
  mock.gp.isPaused = true;
  shim.arrive(mock.gp);
  const sdk = await shim.init(), ev = [];
  sdk.on('game_api_pause', () => ev.push('pause'));
  sdk.on('game_api_resume', () => ev.push('resume'));
  await sleep(20);
  assert.deepEqual(ev, ['pause']);
  mock.emit('resume');
  assert.deepEqual(ev, ['pause', 'resume']);
});

test('GamePush: звук площадки: начальное состояние и шесть событий, настройка звука игрока не трогается', async () => {
  const quiet = await boot({musicMuted: true});
  assert.deepEqual(quiet.sounds, [{on: false}], 'музыки в игре нет: её выключатель звуки не глушит');
  const g = await boot({sfxMuted: true});
  assert.deepEqual(g.sounds, [{on: true}]);
  g.mock.sound('unmute:sfx');
  assert.deepEqual(g.sounds.at(-1), {on: false});
  g.mock.sound('mute');
  assert.deepEqual(g.sounds.at(-1), {on: true});
  g.mock.sound('mute:sfx'); g.mock.sound('unmute');
  assert.deepEqual(g.sounds.at(-1), {on: true}, 'общий звук включён, звуки эффектов ещё выключены');
  g.mock.sound('mute:music'); g.mock.sound('unmute:sfx');
  assert.deepEqual(g.sounds.at(-1), {on: false});
  g.mock.sound('unmute:music');
  const src = read('index.html');
  assert.match(src, /'uzorello:mute', e => \{ extMute = !!\(e\.detail && e\.detail\.on\); hushNow\(\); \}/);
  assert.ok(!/uzorello:mute[^\n]*LS\.set/.test(src));
});

test('GamePush: язык: русские площадки и Пикабу по-русски, остальные по gp.language, незнакомый язык даёт английский', async () => {
  const lang = async o => { const g = await boot(o); return P.langOf({sdk: g.sdk.environment.i18n.lang, nav: ['de-DE'], lock: g.sdk.uzorello.langLock}); };
  for (const type of ['VK', 'OK', 'VK_PLAY', 'MOI_MIR', 'SMARTMARKET', 'FOTOSTRANA', 'BEELINE', 'RUSTORE']) assert.equal(await lang({type, lang: 'en'}), 'ru', type);
  assert.equal(await lang({type: 'PARTNER', tag: 'pikabu', lang: 'en'}), 'ru');
  assert.equal(await lang({type: 'PIKABU', lang: 'en'}), 'ru');
  assert.equal(await lang({type: 'CUSTOM', lang: 'en', referrer: 'https://games.pikabu.ru/game/uzorello'}), 'ru');
  assert.equal(await lang({type: 'CUSTOM', lang: 'en', ancestors: ['https://pikabu.ru']}), 'ru');
  assert.equal(await lang({type: 'YANDEX', lang: 'ru'}), 'ru');
  assert.equal(await lang({type: 'YANDEX', lang: 'tr'}), 'en');
  assert.equal(await lang({type: 'CRAZY_GAMES', lang: 'pt'}), 'pt');
  assert.equal(await lang({type: 'CUSTOM', lang: 'fr'}), 'en');
  assert.equal(await lang({type: 'CUSTOM', lang: ''}), 'en');
});

test('GamePush: выбор игрока главнее площадки везде, кроме OK; на OK язык закреплён', async () => {
  const vk = await boot({type: 'VK'}), ok = await boot({type: 'OK', lang: 'en'});
  assert.equal(vk.sdk.uzorello.langLock, undefined);
  assert.equal(ok.sdk.uzorello.langLock, 'ru');
  assert.equal(P.langOf({saved: 'en', sdk: vk.sdk.environment.i18n.lang, lock: vk.sdk.uzorello.langLock}), 'en');
  assert.equal(P.langOf({url: 'pt', sdk: vk.sdk.environment.i18n.lang}), 'pt');
  assert.equal(P.langOf({saved: 'en', url: 'pt', sdk: ok.sdk.environment.i18n.lang, lock: ok.sdk.uzorello.langLock}), 'ru');
  assert.equal(P.langOf({saved: 'en', lock: ''}), 'en');
  assert.equal(P.langOf({saved: 'en', lock: 'de'}), 'en', 'закрепить можно только язык игры');
  const src = read('index.html');
  assert.ok(src.includes("if (typeof o.langLock === 'string') api.langLock = o.langLock;") && src.includes('P.langOf({ lock: PF.langLock, url:'));
  assert.ok(src.includes('if (PF.langLock) { if (l !== PF.langLock) return; keep = false; }'), 'закреплённый язык не меняется и не записывается как выбор игрока');
  assert.ok(src.includes('.filter(([l]) => !PF.langLock || l === PF.langLock)'), 'в «Настройках» при закреплённом языке других языков нет');
});

test('GamePush: облако читается после player.ready из поля progress; пустое поле — пустое облако', async () => {
  const rec = {v: 1, best: 42};
  const g = await boot({progress: JSON.stringify(rec)});
  const player = await g.sdk.getPlayer();
  assert.deepEqual(await player.getData(), rec);
  assert.deepEqual(g.log, ['get:progress']);
  for (const progress of ['', null, undefined, 0, false]) {
    const e = await boot({progress});
    e.fields.progress = progress;
    assert.equal(await (await e.sdk.getPlayer()).getData(), null, String(progress));
  }
  const obj = await boot();
  obj.fields.progress = rec;
  assert.deepEqual(await (await obj.sdk.getPlayer()).getData(), rec);
});

test('GamePush: облако не готово, сломано или нечитаемо: чтение отклоняется, игра не пишет поверх', async () => {
  for (const o of [{player: 'hang'}, {player: 'fail'}, {player: 'broken'}, {progress: '{broken'}, {progress: '42'}, {progress: 'text'}]) {
    const g = await boot(o), t = Date.now();
    await assert.rejects((await g.sdk.getPlayer()).getData(), JSON.stringify(o));
    assert.ok(Date.now() - t < 400);
  }
  const src = read('index.html');
  assert.ok(src.includes('if (!dirty || !cloudOk || locked || !player || !src) return;'), 'без успешного чтения слой площадки в облако не пишет');
  const slow = await boot({player: 'slow', slow: 150, progress: '{"v":1}'});
  const player = await slow.sdk.getPlayer();
  await assert.rejects(player.getData());
  await sleep(100);
  assert.deepEqual(await player.getData(), {v: 1}, 'повторное чтение после готовности отдаёт запись');
});

test('GamePush: запись: JSON в поле progress, sync не чаще заданного, отказ sync доходит до игры', async () => {
  const g = await boot({}, {sync: 80});
  const player = await g.sdk.getPlayer();
  await player.setData({n: 1}, true);
  assert.deepEqual(g.log, ['set:progress', 'sync']);
  const a = player.setData({n: 2}, true), b = player.setData({n: 3}, true);
  await sleep(30);
  assert.deepEqual(g.log, ['set:progress', 'sync', 'set:progress', 'set:progress']);
  await Promise.all([a, b]);
  assert.deepEqual(g.log.filter(x => x === 'sync').length, 2);
  assert.equal(g.fields.progress, '{"n":3}');
  const nosync = await boot({player: 'nosync'});
  await assert.rejects((await nosync.sdk.getPlayer()).setData({n: 1}, true), /sync failed/, 'событие sync с отказом — запись не принята');
  const unloaded = await boot({progress: ''});
  unloaded.mock.player('load', false);
  await assert.rejects((await unloaded.sdk.getPlayer()).getData(), /not loaded/, 'профиль не загрузился: пустое поле не считается пустым облаком');
  const off = await boot({player: 'offline'});
  await assert.rejects((await off.sdk.getPlayer()).setData({n: 1}, true));
  const broken = await boot({player: 'broken'});
  await assert.rejects((await broken.sdk.getPlayer()).setData({n: 1}, true));
});

const SRC = read('index.html'), FROM = SRC.indexOf('\nPF = (() => {'), PF_CODE = SRC.slice(FROM, SRC.indexOf('/*</pf>*/', FROM));
async function layer(o = {}, opt = {}) {
  const mock = fake({time: 30, ...o}), {win, doc} = page(o);
  const shim = make({win, doc, init: 200, ready: 100, sync: 20, wait: 200, limit: 300, hang: 30, after: 0, ...opt});
  if (o.init !== 'hang') shim.arrive(mock.gp);
  const timer = (fn, ms) => { const t = setTimeout(fn, o.fast && ms >= 3000 ? 60 : ms); if (ms >= 3000 && !o.fast) t.unref(); return t; };
  const PF = new Function('window', 'navigator', 'setTimeout', 'let PF;' + PF_CODE + ';return PF;')({YaGames: {init: shim.init}}, {onLine: true}, timer);
  const pauses = [], late = [];
  PF.onPause((on, why) => pauses.push((on ? 'pause:' : 'resume:') + why));
  PF.onCloud(d => late.push(d));
  const env = await PF.init();
  return {PF, pauses, late, env, mock, shim, log: mock.log, fields: mock.fields};
}

test('GamePush + PF: показ, награда, ранний выход, отсутствие рекламы; игра на время показа стоит и потом идёт', async () => {
  const g = await layer();
  assert.equal(g.PF.on, true);
  assert.deepEqual([g.PF.gap, g.PF.ads, g.PF.langLock, g.PF.patience.full, g.PF.patience.rew], [undefined, true, '', 20000, 30000]);
  assert.equal(await g.PF.fullscreen(), true);
  assert.equal(await g.PF.rewarded(), 'rewarded');
  await sleep(60);
  assert.equal(g.pauses.filter(x => x.startsWith('pause')).length, g.pauses.filter(x => x.startsWith('resume')).length, 'ни одна причина паузы не осталась');
  assert.ok(g.pauses.includes('pause:ad') && g.pauses.includes('pause:pf'));
  assert.equal(await (await layer({ads: 'closed'})).PF.rewarded(), 'closed');
  for (const ads of ['nofill', 'reject', 'none']) {
    const x = await layer({ads});
    assert.equal(await x.PF.rewarded(), 'error', ads);
    assert.equal(await x.PF.fullscreen(), false, ads);
    assert.deepEqual(x.pauses, [], ads);
  }
});

test('GamePush + PF: облако читается при запуске, запись идёт в поле progress; нечитаемое облако игра не трогает', async () => {
  const rec = {v: 1, ts: 5, d: {a: 1}};
  const g = await layer({progress: JSON.stringify(rec)});
  assert.deepEqual(g.env.cloud, rec);
  assert.equal(g.PF.cloud(), true);
  g.PF.push(() => ({v: 1, ts: 6, d: {a: 2}}), true);
  await sleep(80);
  assert.equal(g.fields.progress, '{"v":1,"ts":6,"d":{"a":2}}');
  assert.deepEqual(g.log.filter(x => x !== 'get:progress'), ['set:progress', 'sync']);
  const empty = await layer();
  assert.equal(empty.env.cloud, null);
  assert.equal(empty.PF.cloud(), true, 'в пустое облако запись идёт');
  for (const o of [{progress: '{broken'}, {player: 'fail'}, {player: 'broken'}, {player: 'hang'}]) {
    const x = await layer(o), before = x.fields.progress;
    assert.equal(x.env.cloud, null);
    assert.equal(x.PF.cloud(), false, JSON.stringify(o));
    x.PF.push(() => ({v: 1, ts: 9, d: {}}), true, true);
    await sleep(60);
    assert.equal(x.fields.progress, before);
    assert.ok(!x.log.includes('set:progress') && !x.log.includes('sync'));
  }
  const ok = await layer({type: 'OK', lang: 'en'});
  assert.deepEqual([ok.PF.langLock, ok.PF.lang], ['ru', 'ru']);
});

test('GamePush + PF: SDK молчит — запуск не ждёт дольше срока игры; облако, ответившее позже, отдаётся игре, а не теряется', async () => {
  const t = Date.now(), dead = await layer({init: 'hang', fast: true});
  assert.ok(Date.now() - t < 1000);
  assert.deepEqual([dead.PF.on, dead.env.cloud], [false, null]);
  assert.equal(await dead.PF.fullscreen(), false);
  assert.equal(await dead.PF.rewarded(), 'error');
  const rec = {v: 1, ts: 5, d: {a: 1}};
  const slow = await layer({player: 'slow', slow: 150, progress: JSON.stringify(rec), fast: true}, {ready: 40});
  assert.equal(slow.env.cloud, null);
  assert.equal(slow.PF.cloud(), false, 'пока облако не прочитано, в него ничего не пишется');
  slow.PF.push(() => ({v: 1, ts: 9, d: {}}), true, true);
  await sleep(250);
  assert.deepEqual(slow.late, [rec], 'игра получает опоздавшую запись и сливает её со своей');
  assert.ok(!slow.log.includes('set:progress'));
});

test('сборка GamePush: переходник раньше игры, загрузчик перед </body>, чужих SDK нет, в архиве только игра, исходник цел', () => {
  const before = read('index.html'), r = build(['--dev']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /загружать НЕЛЬЗЯ/);
  const out = read('dist/gamepush/index.html'), at = s => { const i = out.indexOf(s); assert.ok(i >= 0, 'нет ' + s); return i; };
  const order = [at('root.onGPInit = shim.arrive'), at('PF = (() => {'), at(loader(STUB))];
  assert.deepEqual(order, order.slice().sort((a, b) => a - b));
  assert.ok(out.trimEnd().endsWith(loader(STUB) + '\n</body>\n</html>'), 'загрузчик стоит перед </body>');
  assert.equal(out.split('callback=onGPInit').length, 2, 'загрузчик один');
  assert.deepEqual([...new Set(out.match(/(?:https?|wss?):\/\/[^\s'"`)<,]+/g))], ['http://www.w3.org/2000/svg'], 'адресов в странице нет: зеркала SDK записаны внутри загрузчика');
  assert.equal(out.split(/\bfetch\s*\(/).length, 2, 'единственный запрос — проверка зеркал в загрузчике');
  for (const s of ['__tiles', 'build-check', 'offers.json', 'rate.js', '/*', '<!--', 'mock-gamepush', 'vkBridge', '/sdk.js', 'PokiSDK', 'poki-sdk', 'crazygames', 'CrazyGames', 'GD_OPTIONS', 'gamedistribution', 'gamepix', 'GamePix', 'gamemonetize', 'GameMonetize', 'SDK_OPTIONS', 'mc.yandex', 'UZORELLO_YM_ID=', 'UZORELLO_IAP=', 'UZORELLO_ADS=', 'showPreloader', 'showSticky', 'sendBeacon', 'XMLHttpRequest'])
    assert.ok(!out.includes(s), 'лишнее: ' + s);
  for (const s of out.match(/<script>([\s\S]*?)<\/script>/g)) new Function(s.slice(8, -9));
  assert.equal(read('index.html'), before, 'исходник не изменён');
  assert.ok(!existsSync(root + 'dist/uzorello-gamepush.zip'));
  assert.deepEqual(zipList('dist/uzorello-gamepush-NO-ID.zip'), FILES);
  const d = read('dist/gamepush-dev/index.html');
  assert.ok(d.includes('<script src="sdk-gamepush.js"></script>') && d.includes('<script src="mock-gamepush.js"></script>\n</body>') && !d.includes('callback=onGPInit'));
  assert.ok(existsSync(root + 'dist/gamepush-dev/sdk-gamepush.js') && existsSync(root + 'dist/gamepush-dev/mock-gamepush.js'));
  assert.ok(!readdirSync(root + 'dist/gamepush').some(f => /mock|sdk-/.test(f)), 'макета в сборке для площадки нет');
});

test('сборка GamePush: идентификаторы из переменных и ключей, ключ главнее; пример из документации и странные значения не принимаются', () => {
  const ID = '12345', TOKEN = 'TestPublicToken0123456789';
  let r = build([], {GAMEPUSH_PROJECT_ID: ID, GAMEPUSH_PUBLIC_TOKEN: TOKEN});
  assert.equal(r.status, 0, r.stderr); assert.equal(r.stderr, '');
  assert.ok(read('dist/gamepush/index.html').includes('"?projectId=' + ID + '&publicToken=' + TOKEN + '&callback=onGPInit"'));
  assert.ok(existsSync(root + 'dist/uzorello-gamepush.zip') && !existsSync(root + 'dist/uzorello-gamepush-NO-ID.zip'));
  assert.deepEqual(zipList('dist/uzorello-gamepush.zip'), FILES);
  r = build(['--project-id=777', '--public-token=' + 'k'.repeat(32)], {GAMEPUSH_PROJECT_ID: ID, GAMEPUSH_PUBLIC_TOKEN: TOKEN});
  assert.ok(read('dist/gamepush/index.html').includes('projectId=777&publicToken=' + 'k'.repeat(32)));
  for (const [args, env, why] of [[[], {GAMEPUSH_PROJECT_ID: ID}, 'нужны оба значения'], [[], {GAMEPUSH_PROJECT_ID: '2782', GAMEPUSH_PUBLIC_TOKEN: 'xT3RpsJMXpKWHPrTWkv3VBeHJKvCBccT'}, 'пример из документации'],
    [['--project-id="><script>', '--public-token=' + TOKEN], {}, 'разметка'], [['--project-id=1', '--public-token=a&b=c'], {}, 'лишний параметр'], [['--iap'], {}, 'покупки'], [['--ym=1'], {}, 'счётчик'], [['--basic'], {}, 'basic'], [['--prod'], {}, 'неизвестный ключ']]) {
    r = build(args, env);
    assert.equal(r.status, 2, why); assert.match(r.stderr, /сборка остановлена/, why);
  }
  r = build();
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!existsSync(root + 'dist/uzorello-gamepush.zip') && existsSync(root + 'dist/uzorello-gamepush-NO-ID.zip'), 'прежний архив убран');
  assert.deepEqual(ids(['--project-id=5', '--public-token=' + 'a'.repeat(16)], {}), {projectId: '5', publicToken: 'a'.repeat(16), real: true});
  assert.deepEqual(ids([], {}), {...STUB, real: false});
});

test('загрузчик GamePush: четыре официальных зеркала, идентификаторы в адресе, закрытого ключа нет', () => {
  const html = loader({projectId: '5', publicToken: 'abc'}), b64 = html.match(/atob\("([^"]+)"\)/)[1];
  assert.deepEqual(Buffer.from(b64, 'base64').toString().split(','), MIRRORS);
  assert.deepEqual(MIRRORS.map(u => new URL(u).host), ['gs.eponesh.com', 's3.gamepush.com', 's3-eu.gamepush.com', 'gamepush.com']);
  assert.ok(html.endsWith('"?projectId=5&publicToken=abc&callback=onGPInit");</script>'));
  assert.ok(!/secret|private/i.test(html + read('tools/build-gamepush.mjs') + read('tools/sdk-gamepush.js')));
});

test('обычная страница и сборки других площадок о GamePush не знают', async () => {
  const word = /gamepush|onGPInit|eponesh|game-score|gp\.ads/i;
  assert.ok(!word.test(read('index.html')));
  for (const name of ['yandex', 'vk', 'cg', 'poki', 'gd', 'gamepix', 'gamemonetize', 'lib']) assert.ok(!word.test(read('tools/build-' + name + '.mjs')), name);
  for (const name of ['vk', 'cg', 'poki', 'gd', 'gamepix', 'gamemonetize']) assert.ok(!word.test(read('tools/sdk-' + name + '.js')), name);
  for (const name of ['stamp', 'serve', 'deploy-pages', 'publish-gh-pages']) assert.ok(!word.test(read('tools/' + name + '.mjs')), name);
  assert.ok(!/[?&]platform=|get\('platform'\)/.test(read('index.html')), 'параметр ?platform= игра не читает');
  const {stampPage} = await import('../tools/stamp.mjs');
  const web = stampPage(read('index.html'), {sha: 'abc1234', stamp: '2027-01-01T00:00:00Z', url: 'https://example.org/', title: 'Узорелло — найди пару', text: 'Проверка'});
  assert.ok(!word.test(web) && !/getPlayer|showRewardedVideo|game_api_pause|<script[^>]*src=/.test(web), 'в странице для сети нет ни SDK, ни слоя площадки');
});

test('GamePush: видео досмотрено по событию rewarded:reward, а ответа showRewardedVideo нет: награда одна; без события награды нет', async () => {
  const g = await boot();
  let late;
  g.gp.ads.showRewardedVideo = () => new Promise(res => { late = res; });
  const ev = [], p = show(g.sdk, REW, ev);
  g.mock.ad('rewarded:start'); g.mock.ad('rewarded:reward'); g.mock.ad('rewarded:reward'); g.mock.ad('rewarded:close', true);
  assert.deepEqual(await p, ['open', 'rewarded', 'close:true']);
  late(true);
  await sleep(20);
  assert.deepEqual(ev, ['open', 'rewarded', 'close:true'], 'опоздавший ответ второй награды не даёт');
  const stray = await boot();
  stray.mock.ad('rewarded:reward');
  stray.gp.ads.showRewardedVideo = () => new Promise(() => {});
  const q = show(stray.sdk, REW);
  stray.mock.ad('rewarded:reward'); stray.mock.ad('rewarded:start'); stray.mock.ad('rewarded:close', false);
  assert.deepEqual(await q, ['open', 'close:false'], 'событие награды до открытия видео не считается');
});

test('GamePush: общее событие close от другого формата не закрывает открытый показ', async () => {
  const g = await boot();
  let done;
  g.gp.ads.showRewardedVideo = () => new Promise(res => { done = res; });
  const ev = [], p = show(g.sdk, REW, ev);
  g.mock.ad('rewarded:start'); g.mock.ad('close', true);
  await sleep(120);
  assert.deepEqual(ev, ['open'], 'показ ещё идёт');
  assert.deepEqual(g.ev, ['pause']);
  done(true);
  assert.deepEqual(await p, ['open', 'rewarded', 'close:true']);
  const plain = await boot();
  plain.gp.ads.showFullscreen = () => new Promise(() => {});
  const full = show(plain.sdk, FULL);
  plain.mock.ad('start'); plain.mock.ad('close', true);
  assert.deepEqual(await full, ['open', 'close:true'], 'площадка шлёт только общие события: показ открыт и закрыт по ним');
});

test('GamePush: на OK между показами не меньше 180 с, даже если показ начала сама площадка; на других площадках срок прежний', async () => {
  const ok = await boot({type: 'OK'}, {after: 0, okGap: 150});
  assert.deepEqual(await show(ok.sdk, FULL), ['open', 'close:true']);
  assert.deepEqual(await show(ok.sdk, FULL), ['error', 'close:false']);
  await sleep(160);
  assert.deepEqual(await show(ok.sdk, FULL), ['open', 'close:true']);
  await sleep(160);
  ok.mock.ad('fullscreen:start'); ok.mock.ad('fullscreen:close', true);
  assert.deepEqual(await show(ok.sdk, FULL), ['error', 'close:false'], 'показ площадки тоже идёт в счёт');
  assert.deepEqual(await show(ok.sdk, REW), ['open', 'rewarded', 'close:true'], 'видео по кнопке игрока срок не ограничивает');
  const vk = await boot({type: 'VK'}, {after: 0, okGap: 150});
  assert.deepEqual(await show(vk.sdk, FULL), ['open', 'close:true']);
  assert.deepEqual(await show(vk.sdk, FULL), ['open', 'close:true']);
  const real = make(page({})); const m = fake({type: 'OK'}); real.arrive(m.gp);
  const sdk = await real.init();
  m.ad('fullscreen:start'); m.ad('fullscreen:close', true);
  assert.deepEqual(await show(sdk, FULL), ['error', 'close:false'], 'срок по умолчанию — 180 с');
});

test('GamePush: пауза без рекламы, resume потерян: игра отпускается, когда SDK паузу уже не показывает, и следующая пауза доходит', async () => {
  const g = await boot();
  g.mock.emit('pause');
  await sleep(80);
  assert.deepEqual(g.ev, ['pause'], 'SDK ещё держит паузу');
  g.gp.isPaused = false;
  await sleep(80);
  assert.deepEqual(g.ev, ['pause', 'resume']);
  g.mock.emit('pause');
  assert.deepEqual(g.ev, ['pause', 'resume', 'pause']);
  const bare = await boot();
  Object.defineProperty(bare.gp, 'isPaused', {get: () => undefined, set() {}});
  bare.mock.emit('pause');
  await sleep(80);
  assert.deepEqual(bare.ev, ['pause'], 'SDK не сообщает состояние паузы: игра ждёт события resume');
});

test('GamePush: повторное чтение облака идёт на сервер через player.load; пока запись не ушла, прочитанное с сервера её не затирает', async () => {
  const g = await boot({progress: '{"n":1}'}, {sync: 60});
  const player = await g.sdk.getPlayer();
  assert.deepEqual(await player.getData(), {n: 1});
  assert.ok(!g.log.includes('load'), 'первое чтение берёт то, что загрузил SDK');
  g.mock.server.progress = '{"n":7}';
  assert.deepEqual(await (await g.sdk.getPlayer()).getData(), {n: 7}, 'другое устройство записало своё');
  assert.equal(g.log.filter(x => x === 'load').length, 1);
  g.mock.server.progress = '{"n":8}';
  const w = player.setData({n: 9}, true);
  assert.deepEqual(await player.getData(), {n: 9}, 'запись ещё не отправлена: сервер не читается');
  await w;
  assert.equal(g.log.filter(x => x === 'load').length, 1);
  const bad = await boot({progress: '{"n":1}', player: 'noload'});
  const pl = await bad.sdk.getPlayer();
  await pl.getData();
  await assert.rejects(pl.getData(), /not loaded/, 'отказ загрузки — ошибка, а не пустое облако');
  const old = await boot({progress: '{"n":1}'});
  delete old.gp.player.load;
  const po = await old.sdk.getPlayer();
  await po.getData();
  assert.deepEqual(await po.getData(), {n: 1}, 'у SDK нет load: отдаётся местная копия');
});

test('GamePush + PF: звук и пауза площадки, начавшиеся до запуска игры, доходят до неё после подписки', async () => {
  const mock = fake({muted: true}), {win, doc} = page(), events = [];
  mock.gp.isPaused = true;
  const shim = make({win, doc, init: 200, hang: 5000});
  shim.arrive(mock.gp);
  const PF = new Function('window', 'navigator', 'let PF;' + PF_CODE + ';return PF;')({YaGames: {init: shim.init}}, {onLine: true});
  await PF.init();
  win.addEventListener('uzorello:mute', e => events.push(e.detail.on ? 'mute' : 'unmute'));
  PF.onPause((on, why) => events.push((on ? 'pause:' : 'resume:') + why));
  await sleep(20);
  assert.deepEqual(events, [], 'до подписки игры сообщать было некому');
  PF.ready();
  assert.deepEqual(events, ['mute', 'pause:pf']);
  mock.emit('resume'); mock.sound('unmute');
  assert.deepEqual(events, ['mute', 'pause:pf', 'resume:pf', 'unmute']);
  assert.deepEqual(mock.log.filter(x => x === 'gameStart'), ['gameStart']);
});
