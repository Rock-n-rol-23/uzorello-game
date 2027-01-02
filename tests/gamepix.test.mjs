import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {PURE as P} from './pure.mjs';
import {tempBuildRoot} from './helpers.mjs';
import {SDK_URL} from '../tools/build-gamepix.mjs';

globalThis.__shimTest = true;
await import('../tools/sdk-gamepix.js');
await import('../tools/mock-gamepix.js');
const make = globalThis.__gamepixShim, fake = globalThis.__gamepixMock;
const root = fileURLToPath(new URL('..', import.meta.url));
const built = tempBuildRoot();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const read = f => readFileSync((f.startsWith('dist/') ? built : root) + f, 'utf8');
const zipList = f => execFileSync('unzip', ['-Z1', built + f], {encoding: 'utf8'}).trim().split('\n').filter(x => !x.endsWith('/')).sort();
const ws = readdirSync(root + 'ws').filter(f => f.endsWith('.webp')).map(f => 'ws/' + f);
const FULL = 'showFullscreenAdv', REW = 'showRewardedVideo';

async function boot(o = {}, opt = {}) {
  const mock = fake({time: 30, ...o}), win = new EventTarget(), doc = new EventTarget(), ev = [];
  doc.getElementById = () => null;
  win.addEventListener('uzorello:mute', e => ev.push(e.detail.on ? 'mute' : 'unmute'));
  const sdk = await make(o.blocked ? undefined : mock.sdk, {win, doc, wait: 200, tail: 40, ...opt}).init();
  sdk.on('game_api_pause', () => ev.push('pause'));
  sdk.on('game_api_resume', () => ev.push('resume'));
  const ready = async () => { sdk.features.LoadingAPI.ready(); await sleep(40); };
  return {mock, win, doc, sdk, ev, ready, log: mock.log, play: sdk.features.GameplayAPI};
}
const show = (sdk, kind, ev = []) => new Promise(res => {
  sdk.adv[kind]({callbacks: {
    onOpen() { ev.push('open'); }, onRewarded() { ev.push('rewarded'); },
    onError() { ev.push('error'); }, onClose(shown) { ev.push('close:' + shown); res(ev); }
  }});
});

test('GamePix: загрузка по возрастанию, loaded один раз, gameStart один раз и только после loaded', async () => {
  const g = await boot();
  g.play.start();
  assert.deepEqual(g.log, ['loading:10', 'loading:60']);
  await g.ready(); await g.ready();
  g.play.stop(); g.play.start(); g.play.start();
  assert.deepEqual(g.log, ['loading:10', 'loading:60', 'loading:100', 'loaded', 'gameStart']);
  assert.deepEqual(g.mock.bad, []);
});

test('GamePix: язык площадки, неизвестный язык и молчание дают английский', async () => {
  for (const [lang, want] of [['pt', 'pt'], ['en', 'en'], ['de', 'en'], ['el', 'en'], ['', 'en'], [undefined, 'en']]) {
    const g = await boot({lang});
    assert.equal(P.langOf({sdk: g.sdk.environment.i18n.lang, nav: ['ru-RU']}), want, String(lang));
  }
  const b = await boot({blocked: true});
  assert.equal(P.langOf({sdk: b.sdk.environment.i18n.lang, nav: ['ru-RU']}), 'en');
});

test('GamePix: звук площадки глушит игру и не снимается концом паузы', async () => {
  const g = await boot();
  await g.ready();
  g.mock.emit('soundOff');
  assert.deepEqual(g.ev, ['mute']);
  g.mock.emit('pause'); g.mock.emit('resume');
  assert.deepEqual(g.ev, ['mute', 'mute', 'pause', 'mute', 'resume']);
  g.mock.emit('soundOn');
  assert.equal(g.ev.at(-1), 'unmute');
});

test('GamePix: обработчики pause, resume, soundOn и soundOff объявлены так, как их ищет SDK', async () => {
  const g = await boot();
  for (const name of ['pause', 'resume', 'soundOn', 'soundOff']) {
    assert.equal(typeof g.mock.sdk.on[name], 'function', 'GamePix.on.' + name);
    assert.equal(g.mock.sdk[name], g.mock.sdk.on[name], 'GamePix.' + name);
  }
  await g.ready();
  for (const name of ['soundOff', 'pause', 'resume', 'soundOn']) g.mock.emit(name);
  assert.deepEqual(g.mock.bad, []);
  assert.deepEqual(g.ev, ['mute', 'mute', 'pause', 'mute', 'resume', 'unmute']);
  const bare = fake();
  bare.emit('soundOff');
  assert.deepEqual(bare.bad, ['GamePix.soundOff has not been declared']);
});

test('GamePix: у SDK нет объекта on — обработчики всё равно объявлены', async () => {
  const mock = fake(), win = new EventTarget(), doc = new EventTarget(), ev = [];
  doc.getElementById = () => null;
  delete mock.sdk.on;
  win.addEventListener('uzorello:mute', e => ev.push(e.detail.on ? 'mute' : 'unmute'));
  await make(mock.sdk, {win, doc}).init();
  assert.equal(typeof mock.sdk.on.soundOff, 'function');
  mock.sdk.soundOff(); mock.sdk.soundOn();
  assert.deepEqual(ev, ['mute', 'unmute']);
});

test('GamePix: пауза и продолжение не зависят от повторов', async () => {
  const g = await boot();
  await g.ready();
  g.mock.emit('resume');
  assert.deepEqual(g.ev, []);
  g.mock.emit('pause'); g.mock.emit('pause');
  assert.deepEqual(g.ev, ['mute', 'pause']);
  g.mock.emit('resume'); g.mock.emit('resume');
  assert.deepEqual(g.ev, ['mute', 'pause', 'unmute', 'resume']);
});

test('GamePix: пауза до готовности игры доходит до неё после запуска', async () => {
  const g = await boot();
  g.mock.emit('pause');
  assert.deepEqual(g.ev, []);
  await g.ready();
  assert.deepEqual(g.ev, ['mute', 'pause']);
});

test('GamePix: на паузе ввод в игру закрыт, после продолжения открыт', async () => {
  const g = await boot();
  await g.ready();
  let taps = 0;
  g.win.addEventListener('pointerdown', () => { taps++; });
  const tap = () => g.win.dispatchEvent(new Event('pointerdown', {cancelable: true}));
  tap(); assert.equal(taps, 1);
  g.doc.getElementById = () => ({contains: () => true});
  g.mock.emit('pause'); tap(); assert.equal(taps, 1);
  g.mock.emit('resume'); tap(); assert.equal(taps, 2);
});

test('GamePix: вкладка вернулась во время паузы, звук остаётся выключенным', async () => {
  const g = await boot();
  await g.ready();
  g.mock.emit('pause'); g.ev.length = 0;
  g.doc.hidden = false; g.doc.dispatchEvent(new Event('visibilitychange'));
  await sleep(5);
  assert.deepEqual(g.ev, ['mute']);
});

test('GamePix: награда только при success === true', async () => {
  for (const [ads, want] of [['ok', ['open', 'rewarded', 'close:true']], ['cancel', ['open', 'close:false']], ['nofill', ['error', 'close:false']], ['reject', ['error', 'close:false']]]) {
    const g = await boot({ads});
    await g.ready();
    assert.deepEqual(await show(g.sdk, REW), want, ads);
  }
  const g = await boot();
  await g.ready();
  g.mock.sdk.ads.reward = () => Promise.resolve({success: 'yes'});
  assert.deepEqual(await show(g.sdk, REW), ['error', 'close:false']);
});

test('GamePix: показ не запрашивается до loaded, на паузе и поверх другого показа', async () => {
  const early = await boot({loaded: 'hang'});
  await early.ready();
  assert.deepEqual(await show(early.sdk, FULL), ['error', 'close:false']);
  const g = await boot();
  await g.ready();
  g.mock.emit('pause');
  assert.deepEqual(await show(g.sdk, FULL), ['error', 'close:false']);
  g.mock.emit('resume');
  const first = show(g.sdk, REW);
  assert.deepEqual(await show(g.sdk, REW), ['error', 'close:false']);
  assert.deepEqual(await first, ['open', 'rewarded', 'close:true']);
  assert.equal(g.log.filter(x => x === 'reward').length, 1);
});

test('GamePix: показ молчит или не завершился, игра продолжается', async () => {
  const g = await boot({ads: 'hang'});
  await g.ready();
  assert.deepEqual(await show(g.sdk, FULL), ['error', 'close:false']);
  const ev = [], done = show(g.sdk, REW, ev);
  g.mock.emit('pause'); g.mock.emit('resume');
  assert.deepEqual(await done, ['open', 'close:false']);
  g.mock.emit('pause');
  assert.equal(g.ev.at(-1), 'pause');
});

test('GamePix: пауза площадки, начатая во время показа, остаётся после него', async () => {
  const g = await boot();
  await g.ready();
  g.mock.sdk.ads.interstitial = async () => { g.mock.emit('pause'); g.mock.emit('resume'); g.mock.emit('pause'); return {success: true}; };
  assert.deepEqual(await show(g.sdk, FULL), ['open', 'close:true']);
  assert.deepEqual(g.ev, ['mute', 'pause']);
  g.mock.emit('resume');
  assert.deepEqual(g.ev, ['mute', 'pause', 'unmute', 'resume']);
});

test('GamePix: SDK не загрузился, игра запускается без рекламы', async () => {
  const g = await boot({blocked: true});
  await g.ready(); g.play.start();
  assert.equal(g.sdk.uzorello.ads, false);
  assert.deepEqual(await show(g.sdk, REW), ['error', 'close:false']);
});

test('GamePix: частоту показов держит игра: не раньше №3 и не чаще раза в 180 с', async () => {
  const g = await boot(), T = 10 * P.AD_GAP;
  assert.equal(g.sdk.uzorello.adGap, undefined);
  const s = {on: true, noAds: false, mode: 'main', n: 3, start: 0, last: 0, rewarded: 0};
  assert.equal(P.adGate(s, T), true);
  for (const n of [1, 2]) assert.equal(P.adGate({...s, n}, T), false);
  assert.equal(P.AD_GAP, 180000);
  assert.equal(P.adGate({...s, last: T - P.AD_GAP + 1}, T), false);
  assert.equal(P.adGate({...s, last: T - P.AD_GAP}, T), true);
  assert.equal(P.adGate({...s, start: T - 1000}, T), false);
  assert.equal(P.adGate({...s, rewarded: T - 1000}, T), false);
});

test('сборка GamePix: настройки и SDK раньше игры, чужих адресов нет, архив полный, исходник цел', () => {
  const src = read('index.html');
  execFileSync('node', ['tools/build-gamepix.mjs', '--dev'], {cwd: root});
  assert.equal(read('index.html'), src);
  const page = read('dist/gamepix/index.html');
  const head = "<script>window.GamePixConfig = { lifecycle: 'manual' };</script>\n<script src=\"" + SDK_URL + '"></script>\n<script>';
  assert.equal(page.split(head).length, 2);
  assert.equal(page.indexOf('<script'), page.indexOf(head));
  assert.ok(page.indexOf(head) < page.indexOf('root.YaGames = make(root.GamePix)') && page.indexOf('root.YaGames = make(root.GamePix)') < page.indexOf('const PURE'));
  const urls = (page.match(/(?:https?|wss?):\/\/[^\s'"`)<]+/g) || []).filter(u => u !== 'http://www.w3.org/2000/svg');
  assert.deepEqual(urls, [SDK_URL]);
  assert.ok(!/offers\.json|rate\.js|build-check|\bfetch\s*\(|sendBeacon|XMLHttpRequest|metrika|__tiles|mock-gamepix/.test(page));
  assert.ok(!/<a\s|window\.open\s*\(|\b(?:alert|confirm|prompt)\s*\(/.test(page));
  assert.deepEqual(zipList('dist/uzorello-gamepix.zip'), ['icon-192.png', 'index.html', ...ws].sort());
  const dev = read('dist/gamepix-dev/index.html');
  for (const html of [page, dev]) assert.equal(html.match(/<title>[^<]*<\/title>/)[0], '<title>Uzorello - Tile Pairs</title>');
  assert.ok(src.includes('<title>Узорелло — найди пару</title>'));
  assert.ok(dev.includes('<script src="mock-gamepix.js"></script>\n<script src="sdk-gamepix.js"></script>') && existsSync(built + 'dist/gamepix-dev/mock-gamepix.js'));
});

test('сборка GamePix: код игры тот же, что в исходнике, чужие ключи отклоняются', () => {
  execFileSync('node', ['tools/build-gamepix.mjs', '--dev'], {cwd: root});
  const body = s => s.slice(s.indexOf('const PURE'));
  assert.equal(body(read('dist/gamepix/index.html')).includes("? between(go) : go();"), body(read('index.html')).includes("? between(go) : go();"));
  assert.ok(read('dist/gamepix/index.html').includes("t('adFree')"));
  for (const key of ['--ym=1', '--iap', '--basic']) {
    const r = spawnSync('node', ['tools/build-gamepix.mjs', key], {cwd: root, encoding: 'utf8'});
    assert.equal(r.status, 2, key); assert.match(r.stderr, /сборка остановлена/);
  }
});

test('сборки других площадок о GamePix не знают', () => {
  assert.ok(!/gamepix/i.test(read('index.html')));
  for (const name of ['yandex', 'vk', 'cg', 'poki', 'gd']) assert.ok(!/gamepix/i.test(read('tools/build-' + name + '.mjs') + read(name === 'yandex' ? 'tools/build-lib.mjs' : 'tools/sdk-' + name + '.js')), name);
});
