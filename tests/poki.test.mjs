import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {tempBuildRoot} from './helpers.mjs';

globalThis.__shimTest = true;
await import('../tools/sdk-poki.js');
const make = globalThis.__pokiShim;
const root = fileURLToPath(new URL('..', import.meta.url));
const built = tempBuildRoot();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const never = () => new Promise(() => {});
const read = f => readFileSync((f.startsWith('dist/') ? built : root) + f, 'utf8');
const zipList = f => execFileSync('unzip', ['-Z1', built + f], {encoding: 'utf8'}).trim().split('\n').filter(x => !x.endsWith('/')).sort();
const ws = readdirSync(root + 'ws').filter(f => f.endsWith('.webp')).map(f => 'ws/' + f);

function fake(o = {}) {
  const log = [];
  const put = name => (...a) => { log.push(a.length ? [name, ...a].join(':') : name); };
  const ad = name => async onStart => { log.push(name); return (o.ad || (async s => { s(); await sleep(5); return name === 'rewardedBreak' ? true : undefined; }))(onStart); };
  return {
    log, init: () => { log.push('init'); return (o.init || (() => Promise.resolve()))(); },
    getLanguage: () => o.lang || 'en', gameLoadingFinished: put('loaded'), gameplayStart: put('start'), gameplayStop: put('stop'), measure: put('measure'),
    commercialBreak: ad('commercialBreak'), rewardedBreak: ad('rewardedBreak')
  };
}
const FAST = {init: 60, softFull: 40, softRew: 40, hard: 100, limit: 200, flip: 0};
function rig(o, opt) {
  const p = fake(o), win = new EventTarget(), doc = new EventTarget(), mutes = [];
  win.addEventListener('uzorello:mute', e => { mutes.push(e.detail.on); p.log.push(e.detail.on ? 'mute' : 'unmute'); });
  const shim = make(p, Object.assign({win, doc}, FAST, opt));
  return {p, win, doc, mutes, shim, log: p.log, touch: () => doc.dispatchEvent(new Event('pointerdown'))};
}
async function boot(o, opt) { const r = rig(o, opt); r.sdk = await r.shim.init(); r.gp = r.sdk.features.GameplayAPI; return r; }
const show = (sdk, kind, ev = []) => new Promise(res => {
  sdk.adv[kind]({callbacks: {
    onOpen() { ev.push('open'); }, onRewarded() { ev.push('rewarded'); },
    onError() { ev.push('error'); }, onClose(shown) { ev.push('close:' + shown); res(ev); }
  }});
});
const FULL = 'showFullscreenAdv', REW = 'showRewardedVideo';

test('запуск: init один раз, язык от площадки, готовность один раз', async () => {
  const r = await boot({lang: 'pt'});
  assert.equal(await r.shim.init(), r.sdk);
  assert.equal(r.sdk.environment.i18n.lang, 'pt');
  r.sdk.features.LoadingAPI.ready(); r.sdk.features.LoadingAPI.ready();
  assert.deepEqual(r.log, ['init', 'loaded']);
});

test('запуск отклонён, сорвался или молчит: игра пойдёт без площадки', async () => {
  await assert.rejects(rig({init: () => Promise.reject(new Error('x'))}).shim.init());
  await assert.rejects(rig({init: () => { throw new Error('x'); }}).shim.init());
  const t = Date.now();
  await assert.rejects(rig({init: never}).shim.init());
  assert.ok(Date.now() - t >= 50 && Date.now() - t < 1000);
});

test('блокировщик не пустил основную часть SDK: отказ сразу, а не по сроку', async () => {
  const fail = (win, src) => { const e = new Event('error'); Object.defineProperty(e, 'target', {value: {src}}); win.dispatchEvent(e); };
  const core = 'https://game-cdn.poki.com/scripts/abc/poki-sdk-core-abc.js';
  const r = rig({init: never}, {init: 60000}), p = r.shim.init();
  fail(r.win, 'https://example.com/pic.png');
  fail(r.win, core);
  await assert.rejects(p, /failed to load/);
});

test('облако: записи нет, местное сохранение остаётся у игры', async () => {
  const r = await boot(), player = await r.sdk.getPlayer({scopes: false});
  assert.equal(await player.getData(), null);
  await player.setData({v: 1}, true);
  assert.deepEqual(r.log, ['init']);
});

test('gameplayStart ждёт первого ввода, одинаковые события подряд не уходят', async () => {
  const r = await boot();
  r.gp.stop(); r.gp.start(); r.gp.start();
  assert.deepEqual(r.log, ['init']);
  r.touch(); r.touch(); r.gp.start();
  assert.deepEqual(r.log, ['init', 'start']);
  r.gp.stop(); r.gp.stop();
  assert.deepEqual(r.log, ['init', 'start', 'stop']);
});

test('частое переключение: между gameplayStop и gameplayStart есть пауза', async () => {
  const r = await boot({}, {flip: 40});
  r.touch(); r.gp.start(); r.gp.stop(); r.gp.start();
  assert.deepEqual(r.log, ['init', 'start', 'stop']);
  await sleep(80);
  assert.deepEqual(r.log, ['init', 'start', 'stop', 'start']);
});

test('показ между раскладами показан, звук выключается на время показа', async () => {
  const r = await boot();
  assert.deepEqual(await show(r.sdk, FULL), ['open', 'close:true']);
  assert.deepEqual(r.log, ['init', 'mute', 'commercialBreak', 'unmute']);
});

test('показ между раскладами не показан или сорвался: открытия нет', async () => {
  for (const ad of [async () => undefined, async () => { throw new Error('x'); }]) {
    const r = await boot({ad});
    assert.deepEqual(await show(r.sdk, FULL), ['error', 'close:false']);
    await sleep(5);
    assert.deepEqual(r.mutes, [true, false]);
  }
});

test('ролик за награду: награда раньше закрытия и только при true', async () => {
  assert.deepEqual(await show((await boot()).sdk, REW), ['open', 'rewarded', 'close:true']);
  assert.deepEqual(await show((await boot({ad: async s => { s(); return false; }})).sdk, REW), ['open', 'close:false']);
  assert.deepEqual(await show((await boot({ad: async () => false})).sdk, REW), ['error', 'close:false']);
  assert.deepEqual(await show((await boot({ad: async () => { throw new Error('x'); }})).sdk, REW), ['error', 'close:false']);
});

test('во время показа события не уходят, после него игра снова идёт', async () => {
  const r = await boot({ad: async s => { s(); await sleep(20); return true; }});
  r.touch(); r.gp.start();
  await new Promise(res => r.sdk.adv[REW]({callbacks: {
    onOpen() { r.gp.stop(); r.gp.start(); r.gp.stop(); }, onClose() { r.gp.start(); res(); }
  }}));
  await sleep(10);
  assert.deepEqual(r.log, ['init', 'start', 'stop', 'mute', 'rewardedBreak', 'unmute', 'start']);
});

test('показ молчит: звук и события возвращаются, отказ приходит позже', async () => {
  let n = 0;
  const r = await boot({ad: s => n++ ? (s(), Promise.resolve()) : never()});
  r.touch(); r.gp.start();
  const ev = [], done = show(r.sdk, FULL, ev);
  assert.deepEqual(await show(r.sdk, REW), ['error', 'close:false']);
  assert.equal(n, 1);
  await sleep(65);
  assert.deepEqual(ev, []);
  assert.deepEqual(r.log, ['init', 'start', 'stop', 'mute', 'commercialBreak', 'unmute', 'start']);
  assert.deepEqual(await done, ['error', 'close:false']);
});

test('сборка для Poki: SDK и переходник на месте, архив полный, исходник цел', () => {
  const src = read('index.html');
  execFileSync('node', ['tools/build-poki.mjs', '--dev'], {cwd: root});
  assert.equal(read('index.html'), src);
  const page = read('dist/poki/index.html');
  const tag = '<script src="https://game-cdn.poki.com/scripts/v2/poki-sdk.js"></script>';
  assert.equal(page.split(tag).length - 1, 1);
  assert.ok(page.indexOf(tag) < page.indexOf('gameLoadingFinished') && page.indexOf('gameLoadingFinished') < page.indexOf('const PURE'));
  assert.ok(page.includes('commercialBreak') && page.includes('rewardedBreak') && page.includes('gameplayStart'));
  const urls = (page.match(/https?:\/\/[^\s'"`)<]+/g) || []).filter(u => u !== 'http://www.w3.org/2000/svg' && !u.startsWith('https://game-cdn.poki.com/'));
  assert.deepEqual([...new Set(urls)], []);
  assert.ok(!/offers\.json|rate\.js|build-check|\bfetch\s*\(|__tiles|mock-poki/.test(page));
  assert.deepEqual(zipList('dist/uzorello-poki.zip'), ['icon-192.png', 'index.html', ...ws].sort());
  const dev = read('dist/poki-dev/index.html');
  assert.ok(dev.includes('<script src="mock-poki.js"></script>\n<script src="sdk-poki.js"></script>') && existsSync(built + 'dist/poki-dev/mock-poki.js'));
});
