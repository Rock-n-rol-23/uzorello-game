import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {tempBuildRoot} from './helpers.mjs';

globalThis.__shimTest = true;
await import('../tools/sdk-cg.js');
const make = globalThis.__cgShim;
const root = fileURLToPath(new URL('..', import.meta.url));
const built = tempBuildRoot();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const cgError = code => ({code, message: 'проверка'});
const read = f => readFileSync((f.startsWith('dist/') ? built : root) + f, 'utf8');
const zipList = f => execFileSync('unzip', ['-Z1', built + f], {encoding: 'utf8'}).trim().split('\n').filter(x => !x.endsWith('/')).sort();
const ws = readdirSync(root + 'ws').filter(f => f.endsWith('.webp')).map(f => 'ws/' + f);

function fake(o = {}) {
  const log = [], store = o.store || {}, listeners = [], settings = {disableChat: false, muteAudio: !!o.mute};
  const note = name => () => { log.push(name); if (o.boom) throw cgError('other'); };
  const guard = () => { if (o.data) throw cgError(o.data); };
  let env = 'uninitialized';
  const modules = {
    ad: {requestAd(type, cb) {
      log.push('ad.' + type);
      s.cb = cb;
      if (o.ads === 'throw') throw cgError('other');
      if (o.ads === 'reject') return Promise.reject(cgError('other'));
      if (o.ads === 'hang') return;
      setTimeout(() => {
        if (o.ads === 'off') { cb.adError(cgError('adsDisabled')); return; }
        if (o.ads === 'fail') { cb.adError(cgError('unfilled')); return; }
        cb.adStarted();
        setTimeout(() => o.ads === 'broken' ? cb.adError(cgError('other')) : cb.adFinished(), 5);
      }, 5);
    }},
    game: {
      settings, happytime: note('happytime'), gameplayStart: note('start'), gameplayStop: note('stop'),
      loadingStart: note('loadingStart'), loadingStop: note('loadingStop'),
      addSettingsChangeListener(fn) { listeners.push(fn); }
    },
    user: {systemInfo: {locale: o.locale === undefined ? 'pt-BR' : o.locale}},
    data: {
      getItem(k) { guard(); log.push('data.get'); return k in store ? store[k] : null; },
      setItem(k, v) { guard(); log.push('data.set'); store[k] = v; }
    }
  };
  const s = {
    log, store,
    mute(on) { settings.muteAudio = on; listeners.forEach(fn => fn(settings)); },
    get environment() { return env; },
    init() {
      log.push('init');
      if (o.init === 'hang') return new Promise(() => {});
      if (o.init === 'fail') return Promise.reject(cgError('initFailed'));
      return sleep(o.initMs || 0).then(() => { env = o.env || 'crazygames'; });
    }
  };
  for (const k of Object.keys(modules)) Object.defineProperty(s, k, {get() { if (env !== 'crazygames' && env !== 'local') throw cgError('sdkDisabled'); return modules[k]; }});
  return s;
}
const FAST = {init: 300, step: 40};
async function boot(s, opt) {
  const target = new EventTarget(), mutes = [];
  target.addEventListener('uzorello:mute', e => mutes.push(e.detail.on));
  const sdk = await make(s, Object.assign({target}, FAST, opt)).init();
  return {sdk, target, mutes, player: await sdk.getPlayer()};
}
const show = (sdk, kind, ev = []) => new Promise(res => {
  sdk.adv[kind]({callbacks: {
    onOpen() { ev.push('open'); }, onRewarded() { ev.push('rewarded'); },
    onError(e) { ev.push(e && e.unopened ? 'error:unopened' : 'error'); }, onClose(shown) { ev.push('close:' + shown); res(ev); }
  }});
});
const count = (s, name) => s.log.filter(x => x === name).length;

test('happytime уходит в SDK CrazyGames', async () => {
  const s = fake(), {sdk} = await boot(s);
  sdk.features.Happy.ping();
  assert.ok(s.log.includes('happytime'));
});

test('запуск: init, начало загрузки, язык из systemInfo; ready завершает загрузку', async () => {
  const s = fake(), {sdk} = await boot(s);
  assert.deepEqual(s.log, ['init', 'loadingStart']);
  assert.equal(sdk.environment.i18n.lang, 'pt-BR');
  sdk.features.LoadingAPI.ready();
  assert.deepEqual(s.log, ['init', 'loadingStart', 'loadingStop']);
  assert.equal((await boot(fake({locale: null}))).sdk.environment.i18n.lang, 'en');
});

test('SDK отказал, молчит, не загрузился или выключен: запуск отклоняется', async () => {
  await assert.rejects(boot(fake({init: 'fail'})), Error);
  const t = Date.now();
  await assert.rejects(boot(fake({init: 'hang'}), {init: 80}));
  assert.ok(Date.now() - t >= 70 && Date.now() - t < 280);
  await assert.rejects(boot(fake({env: 'disabled'})), /disabled|not available/);
  await assert.rejects(boot(() => Promise.reject(new Error('скрипт не загрузился'))), /не загрузился/);
});

test('реклама между раскладами и ролик за помощь', async () => {
  const s = fake(), {sdk} = await boot(s);
  assert.deepEqual(await show(sdk, 'showFullscreenAdv'), ['open', 'close:true']);
  assert.equal(count(s, 'ad.midgame'), 1);
  assert.deepEqual(await show(sdk, 'showRewardedVideo'), ['open', 'rewarded', 'close:true']);
  assert.equal(count(s, 'ad.rewarded'), 1);
});

test('рекламы нет или запрос сорвался: открытия не было, награды нет', async () => {
  for (const ads of ['fail', 'throw', 'reject']) for (const kind of ['showFullscreenAdv', 'showRewardedVideo'])
    assert.deepEqual(await show((await boot(fake({ads}))).sdk, kind), ['error:unopened', 'close:false'], ads + ' ' + kind);
});

test('реклама выключена площадкой: игра узнаёт об этом с первого отказа', async () => {
  const b = await boot(fake({ads: 'off'})), said = [];
  b.target.addEventListener('uzorello:ads', e => said.push(e.detail.on));
  assert.deepEqual(await show(b.sdk, 'showRewardedVideo'), ['error:unopened', 'close:false']);
  assert.deepEqual([b.sdk.uzorello.ads, said], [false, [false]]);
});

test('сборка первого этапа: рекламы нет с самого запуска', async () => {
  const b = await boot(fake(), {ads: false});
  assert.equal(b.sdk.uzorello.ads, false);
  assert.deepEqual(await show(b.sdk, 'showFullscreenAdv'), ['error:unopened', 'close:false']);
  assert.deepEqual(await show(b.sdk, 'showRewardedVideo'), ['error:unopened', 'close:false']);
});

test('в странице: window.UZORELLO_ADS=false выключает рекламу с запуска', async () => {
  const code = read('tools/sdk-cg.js');
  const page = async flag => {
    const s = fake(), win = {CrazyGames: {SDK: s}, setTimeout, clearTimeout, setInterval, clearInterval, CustomEvent, document: {addEventListener() {}},
      addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; }};
    if (flag !== undefined) win.UZORELLO_ADS = flag;
    win.window = win; vm.runInNewContext(code, win);
    return (await win.YaGames.init()).uzorello.ads;
  };
  assert.deepEqual([await page(false), await page(undefined), await page(true)], [false, undefined, undefined]);
});

test('после досмотренного ролика показ между раскладами не запрашивается, пока не пройдёт пауза', async () => {
  const s = fake(), {sdk} = await boot(s, {rest: 60});
  assert.deepEqual(await show(sdk, 'showRewardedVideo'), ['open', 'rewarded', 'close:true']);
  assert.deepEqual(await show(sdk, 'showFullscreenAdv'), ['close:false']);
  assert.equal(count(s, 'ad.midgame'), 0);
  await sleep(70);
  assert.deepEqual(await show(sdk, 'showFullscreenAdv'), ['open', 'close:true']);
});

test('muteAudio: просьба о тишине при запуске и при каждой смене', async () => {
  const s = fake({mute: true}), {mutes} = await boot(s);
  assert.deepEqual(mutes, [true]);
  s.mute(true); s.mute(false); s.mute(true);
  assert.deepEqual(mutes, [true, false, true]);
});

test('сохранения: пустое облако, запись и чтение, старая запись читается', async () => {
  const store = {}, rec = {v: 1, ts: 1, d: {v: 3, pr: {v: 3, next: 4}}};
  const {player} = await boot(fake({store}));
  assert.deepEqual(await player.getData(), {});
  await player.setData(rec, true);
  assert.deepEqual(await (await boot(fake({store}))).player.getData(), rec);
  assert.deepEqual(await (await boot(fake({store: {uzorello: '{обрыв'}}))).player.getData(), {});
});

test('модуль данных выключен: облака нет и ошибок нет; другая ошибка чтения не выдаётся за пустое облако', async () => {
  const off = (await boot(fake({data: 'dataModuleDisabled'}))).player;
  assert.deepEqual(await off.getData(), {});
  await off.setData({n: 1}, true);
  const bad = (await boot(fake({data: 'other'}))).player;
  await assert.rejects(bad.getData());
});

test('вкладку скрыли: gameplayStop не шлётся', async () => {
  const doc = Object.assign(new EventTarget(), {hidden: false});
  globalThis.document = doc;
  try {
    const s = fake(), {sdk} = await boot(s), g = sdk.features.GameplayAPI, flip = v => { doc.hidden = v; doc.dispatchEvent(new Event('visibilitychange')); };
    g.start();
    flip(true); g.stop();
    await sleep(60);
    flip(false); g.start();
    await sleep(60);
    assert.deepEqual([count(s, 'start'), count(s, 'stop')], [1, 0]);
  } finally { delete globalThis.document; }
});

test('сборка CrazyGames: SDK v3, переходник, архив; Basic без кнопок за ролик в переходнике', () => {
  const src = read('index.html');
  execFileSync('node', ['tools/build-cg.mjs', '--dev'], {cwd: root});
  assert.equal(read('index.html'), src);
  const page = read('dist/cg/index.html');
  assert.ok(page.includes('src="https://sdk.crazygames.com/crazygames-sdk-v3.js"'));
  assert.ok(page.includes('loadingStart') && page.includes('gameplayStart') && page.includes('requestAd'));
  assert.ok(!page.includes('UZORELLO_ADS=false'));
  const urls = (page.match(/https?:\/\/[^\s'"`)<]+/g) || []).filter(u => u !== 'http://www.w3.org/2000/svg' && u !== 'https://sdk.crazygames.com/crazygames-sdk-v3.js');
  assert.deepEqual([...new Set(urls)], []);
  assert.deepEqual(zipList('dist/uzorello-cg.zip'), ['icon-192.png', 'index.html', ...ws].sort());
  execFileSync('node', ['tools/build-cg.mjs', '--basic'], {cwd: root});
  const basic = read('dist/cg-basic/index.html');
  assert.ok(basic.includes('window.UZORELLO_ADS=false;'));
  assert.ok(!page.includes('window.UZORELLO_ADS=false;'));
  assert.deepEqual(zipList('dist/uzorello-cg-basic.zip'), ['icon-192.png', 'index.html', ...ws].sort());
  const dev = read('dist/cg-dev/index.html');
  assert.ok(dev.includes('mock-cg.js') && existsSync(built + 'dist/cg-dev/sdk-cg.js'));
});
