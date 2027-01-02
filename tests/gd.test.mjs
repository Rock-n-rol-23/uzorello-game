import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {tempBuildRoot} from './helpers.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const built = tempBuildRoot();
globalThis.__shimTest = true;
await import('../tools/sdk-gd.js');
const make = globalThis.__gdShim;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const read = f => readFileSync((f.startsWith('dist/') ? built : root) + f, 'utf8');
const zipList = f => execFileSync('unzip', ['-Z1', built + f], {encoding: 'utf8'}).trim().split('\n').filter(x => !x.endsWith('/')).sort();
const ws = readdirSync(root + 'ws').filter(f => f.endsWith('.webp')).map(f => 'ws/' + f);
const FAST = {init: 300, err: 40, wait: 400, grace: 15, tail: 40, hang: 60, limit: 1000, touch: 0, preroll: false};

async function boot(script) {
  const calls = [], ev = [];
  let shim;
  const emit = name => shim.onEvent({name});
  const gd = {showAd(type) { calls.push(type); return script ? script(emit, type) : Promise.resolve(); }, preloadAd() { return Promise.resolve(); }};
  shim = make(() => gd, FAST);
  const p = shim.init();
  emit('SDK_READY');
  const sdk = await p;
  sdk.on('game_api_pause', () => ev.push('pause'));
  sdk.on('game_api_resume', () => ev.push('resume'));
  return {shim, sdk, emit, calls, ev};
}

test('GameDistribution: запуск, облака нет, язык из браузера', async () => {
  const b = await boot();
  assert.equal(b.sdk.uzorello.adGap, 0);
  assert.equal(await b.sdk.getPlayer().then(p => p.getData()), null);
  await b.sdk.getPlayer().then(p => p.setData({a: 1}));
});

test('GameDistribution: interstitial и rewarded доходят до игры', async () => {
  const play = (...names) => async emit => { for (const n of names) { await sleep(5); emit(n); } };
  const b = await boot(play('SDK_GAME_PAUSE', 'STARTED', 'COMPLETE', 'SDK_GAME_START'));
  const full = await new Promise(res => b.sdk.adv.showFullscreenAdv({callbacks: {onOpen() { b.ev.push('open'); }, onClose(v) { b.ev.push('close:' + v); res(b.ev); }}}));
  assert.deepEqual(b.calls, ['interstitial']);
  assert.ok(full.includes('open') && full.includes('close:true'));
  const r = await boot(play('SDK_GAME_PAUSE', 'STARTED', 'SDK_REWARDED_WATCH_COMPLETE', 'SDK_GAME_START'));
  const got = await new Promise(res => r.sdk.adv.showRewardedVideo({callbacks: {onRewarded() { r.ev.push('rewarded'); }, onClose(v) { r.ev.push('close:' + v); res(r.ev); }}}));
  assert.deepEqual(r.calls, ['rewarded']);
  assert.ok(got.includes('rewarded') && got.includes('close:true'));
});

test('сборка GameDistribution: SDK с адреса площадки, без своих сетевых запросов', () => {
  const out = execFileSync('node', ['tools/build-gd.mjs', '--dev'], {cwd: root, encoding: 'utf8'});
  assert.match(out, /uzorello-gd-NO-ID\.zip/);
  const page = read('dist/gd/index.html');
  assert.ok(page.includes('https://html5.api.gamedistribution.com/main.min.js'));
  assert.ok(page.includes('GD_OPTIONS'));
  assert.ok(!/offers\.json|rate\.js|build-check/.test(page));
  assert.deepEqual(zipList('dist/uzorello-gd-NO-ID.zip'), ['icon-192.png', 'index.html', ...ws].sort());
  assert.ok(existsSync(built + 'dist/gd-dev/mock-gd.js'));
});
