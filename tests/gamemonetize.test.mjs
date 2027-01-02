import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {PURE as P} from './pure.mjs';
import {tempBuildRoot} from './helpers.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const built = tempBuildRoot();
globalThis.__shimTest = true;
await import('../tools/sdk-gamemonetize.js');
const make = globalThis.__gamemonetizeShim;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const within = (p, ms, text) => Promise.race([p, sleep(ms).then(() => { throw new Error(text); })]);
const until = async (fn, text) => { for (let i = 0; i < 400; i++) { if (fn()) return; await sleep(5); } assert.fail('не дождались: ' + text); };

const FAST = {silent: 120, wait: 400, tail: 40, hang: 60, limit: 1000, touch: 0, poll: 0, after: 0};
function rig(o = {}, opt) {
  const calls = [], ev = [], mutes = [], offers = [];
  let shim, answer = null;
  const emit = name => shim.onEvent({name});
  const fake = {
    showBanner() { calls.push('banner'); if (o.banner) o.banner(emit); },
    rewardedReady() { calls.push('ready?'); return o.ready === undefined ? true : typeof o.ready === 'function' ? o.ready() : o.ready; },
    showRewarded() { calls.push('rewarded'); return o.rewarded ? o.rewarded(emit) : new Promise(r => { answer = r; }); }
  };
  shim = make(() => (o.gone ? null : fake), Object.assign({mute: on => mutes.push(on), ads: on => offers.push(on)}, FAST, opt));
  const shown = () => calls.filter(c => c !== 'ready?');
  return {shim, emit, calls, shown, ev, mutes, offers, fake, answer: r => answer(r)};
}
async function boot(o, opt) {
  const b = rig(o, opt);
  b.sdk = await b.shim.init();
  b.sdk.on('game_api_pause', () => b.ev.push('pause'));
  b.sdk.on('game_api_resume', () => b.ev.push('resume'));
  if (!o || o.live !== false) { b.emit('SDK_READY'); await sleep(2); }
  return b;
}
const show = (b, kind) => within(new Promise(res => {
  const ev = b.ev;
  b.sdk.adv[kind]({callbacks: {
    onOpen() { ev.push('open'); }, onRewarded() { ev.push('rewarded'); },
    onError(e) { ev.push('error:' + String(e && e.message).replace('gamemonetize: ', '')); }, onClose(shown) { ev.push('close:' + shown); res(ev); }
  }});
}), 2000, 'показ не завершился');
const full = b => show(b, 'showFullscreenAdv'), rew = b => show(b, 'showRewardedVideo');
const play = (...names) => async emit => { for (const n of names) { await sleep(5); emit(n); } };
const reward = (result, ...names) => async emit => { for (const n of names) { await sleep(5); emit(n); } return result; };

test('запуск: игра получает площадку сразу, не дожидаясь SDK; реклама включается по SDK_READY', async () => {
  const b = rig(), p = b.shim.init();
  assert.equal(b.shim.init(), p);
  const sdk = await within(p, 50, 'запуск ждёт SDK');
  assert.equal(sdk.environment.i18n.lang, 'en');
  assert.equal(sdk.uzorello.ads, false);
  assert.equal(sdk.uzorello.adGap, undefined, 'промежуток между показами остаётся игровым');
  assert.deepEqual([sdk.clipboard, sdk.shortcut, sdk.getPayments, sdk.leaderboards], [undefined, undefined, undefined, undefined]);
  sdk.features.LoadingAPI.ready(); sdk.features.GameplayAPI.start(); sdk.features.GameplayAPI.stop();
  assert.deepEqual(b.shown(), [], 'ни при запуске, ни при начале игры реклама не запрашивается');
  b.emit('SDK_READY');
  await sleep(2);
  assert.deepEqual([sdk.uzorello.ads, b.offers], [true, [true]]);
});

test('SDK заблокирован, молчит или сломан: игра идёт без рекламы, запросы получают отказ', async () => {
  const blocked = await boot({live: false});
  blocked.shim.blocked();
  assert.deepEqual(await full(blocked), ['error:not_ready', 'close:false']);
  assert.deepEqual(await rew(blocked), ['error:not_ready', 'close:false', 'error:not_ready', 'close:false']);
  assert.deepEqual([blocked.shown(), blocked.offers, blocked.sdk.uzorello.ads], [[], [], false]);

  const gone = await boot({gone: true});
  assert.deepEqual(await full(gone), ['error:not_ready', 'close:false']);
  assert.equal(gone.sdk.uzorello.ads, false);

  const broken = await boot({ready() { throw new Error('сломан'); }});
  assert.equal(broken.sdk.uzorello.ads, false);

  const failed = await boot();
  failed.emit('SDK_GAME_PAUSE');
  failed.emit('SDK_ERROR');
  assert.deepEqual([failed.ev, failed.offers, failed.sdk.uzorello.ads], [['pause', 'resume'], [true, false], false]);
  assert.deepEqual((await full(failed)).slice(2), ['error:not_ready', 'close:false']);
  failed.emit('SDK_READY');
  await sleep(2);
  assert.deepEqual(failed.offers, [true, false, true], 'SDK ожил: реклама возвращается');
});

test('облака нет: чтение отдаёт null, запись соглашается', async () => {
  const {sdk} = await boot(), p = await sdk.getPlayer({scopes: false});
  assert.equal(await p.getData(), null);
  await p.setData({a: 1}, true);
});

test('реклама между раскладами: пауза, показ, закрытие', async () => {
  const b = await boot({banner: play('SDK_GAME_PAUSE', 'STARTED', 'COMPLETE', 'SDK_GAME_START')});
  assert.deepEqual(await full(b), ['pause', 'open', 'resume', 'close:true']);
  assert.deepEqual(b.shown(), ['banner']);
});

test('реклама между раскладами пропущена или сорвалась: SDK_GAME_START без паузы, игра не вставала', async () => {
  const soon = await boot({banner: play('SDK_GAME_START')});
  assert.deepEqual(await full(soon), ['error:no_ad', 'close:false']);
  const broken = await boot({banner() { throw new Error('сломан'); }});
  assert.deepEqual(await full(broken), ['error:error', 'close:false']);
  const failed = await boot({banner: play('AD_ERROR', 'AD_CANCELED', 'SDK_GAME_START')});
  assert.deepEqual(await full(failed), ['error:no_ad', 'close:false']);
  assert.deepEqual(await full(failed), ['error:no_ad', 'close:false', 'error:no_ad', 'close:false'], 'следующий запрос возможен');
});

test('площадка молчит: показ закрывается по короткому сроку; опоздавшая реклама всё равно ставит паузу', async () => {
  const b = await boot(), t = Date.now();
  assert.deepEqual(await full(b), ['error:timeout', 'close:false']);
  assert.ok(Date.now() - t >= FAST.silent - 10 && Date.now() - t < FAST.wait);
  b.emit('SDK_GAME_PAUSE'); b.emit('SDK_GAME_START');
  assert.deepEqual(b.ev.slice(2), ['pause', 'resume']);
});

test('SDK_GAME_START потерялась: показ и пауза заканчиваются по пределу', async () => {
  const b = await boot({banner: play('SDK_GAME_PAUSE', 'STARTED')});
  assert.deepEqual(await full(b), ['pause', 'open', 'resume', 'close:true']);
});

test('второй показ, пока идёт первый, получает отказ, первый не страдает', async () => {
  const b = await boot({banner: play('SDK_GAME_PAUSE', 'STARTED', 'SDK_GAME_START')});
  const first = full(b), second = [];
  b.sdk.adv.showRewardedVideo({callbacks: {onRewarded() { second.push('rewarded'); }, onError() { second.push('error'); }, onClose(v) { second.push('close:' + v); }}});
  await first;
  assert.deepEqual(second, ['error', 'close:false']);
  assert.deepEqual(b.shown(), ['banner']);
});

test('ролик досмотрен: вызов SDK идёт прямо в вызове игры, награда одна и только по ответу showRewarded', async () => {
  const b = await boot(), ev = b.ev;
  const done = rew(b);
  assert.deepEqual(b.shown(), ['rewarded'], 'showRewarded вызван синхронно, внутри нажатия');
  b.emit('SDK_GAME_PAUSE'); b.emit('STARTED'); b.emit('COMPLETE');
  b.emit('SDK_REWARDED_GRANTED');
  await sleep(10);
  assert.deepEqual(ev, ['pause', 'open'], 'событие SDK_REWARDED_GRANTED награду не даёт');
  b.emit('SDK_GAME_START');
  b.answer({rewarded: true, reason: 'completed'});
  assert.deepEqual(await done, ['pause', 'open', 'resume', 'rewarded', 'close:true']);
  b.answer({rewarded: true, reason: 'completed'});
  b.emit('SDK_REWARDED_GRANTED'); b.emit('SDK_GAME_START');
  await sleep(80);
  assert.deepEqual(ev, ['pause', 'open', 'resume', 'rewarded', 'close:true'], 'повторные и опоздавшие ответы ничего не добавляют');
});

test('ответ showRewarded пришёл раньше SDK_GAME_START: награда отдана, пауза снимается событием или по сроку', async () => {
  const a = await boot({rewarded: reward({rewarded: true, reason: 'completed'}, 'SDK_GAME_PAUSE')});
  assert.deepEqual(await rew(a), ['pause', 'open', 'rewarded', 'close:true']);
  await until(() => a.ev.includes('resume'), 'пауза снята');
});

test('ролик закрыт раньше времени: открывался, награды нет', async () => {
  const b = await boot({rewarded: reward({rewarded: false, reason: 'skipped'}, 'SDK_GAME_PAUSE', 'SKIPPED', 'SDK_REWARDED_SKIPPED', 'SDK_GAME_START')});
  assert.deepEqual(await rew(b), ['pause', 'open', 'resume', 'close:false']);
});

test('ролика нет, лимит, не то нажатие и прочие отказы: игра не вставала, награды нет, причина названа', async () => {
  for (const reason of ['no_ad', 'timeout', 'no_click', 'limit', 'busy', 'bot', 'not_ready', 'disabled']) {
    const b = await boot({rewarded: reward({rewarded: false, reason}, 'SDK_REWARDED_SKIPPED', 'SDK_GAME_START')});
    assert.deepEqual(await rew(b), ['error:' + reason, 'close:false'], reason);
  }
  for (const odd of [() => Promise.reject(new Error('x')), () => Promise.resolve(), () => Promise.resolve({rewarded: 'yes'}), () => { throw new Error('x'); }]) {
    const b = await boot({rewarded: odd});
    assert.equal((await rew(b)).pop(), 'close:false');
    assert.ok(!b.ev.includes('rewarded'));
  }
});

test('ролик: SDK молчит — отказ по сроку; ответ потерялся после показа — показ закрыт без награды', async () => {
  const silent = await boot();
  assert.deepEqual(await rew(silent), ['error:timeout', 'close:false']);
  silent.answer({rewarded: true, reason: 'completed'});
  await sleep(10);
  assert.ok(!silent.ev.includes('rewarded'), 'ответ после отказа награду не даёт');
  const lost = await boot({rewarded: emit => { play('SDK_GAME_PAUSE', 'SDK_GAME_START')(emit); return new Promise(() => {}); }});
  assert.deepEqual(await rew(lost), ['pause', 'open', 'resume', 'close:false']);
});

test('сразу за роликом рекламы между раскладами нет: SDK не вызывается, позже показ возможен', async () => {
  const b = await boot({banner: play('SDK_GAME_PAUSE', 'SDK_GAME_START'), rewarded: reward({rewarded: true, reason: 'completed'}, 'SDK_GAME_PAUSE', 'SDK_GAME_START')}, {after: 150});
  assert.deepEqual(await full(b), ['pause', 'open', 'resume', 'close:true'], 'до ролика реклама идёт');
  await rew(b);
  assert.deepEqual((await full(b)).slice(-2), ['error:after_rewarded', 'close:false']);
  assert.deepEqual(b.shown(), ['banner', 'rewarded']);
  await sleep(170);
  assert.deepEqual((await full(b)).slice(-4), ['pause', 'open', 'resume', 'close:true']);
  const skipped = await boot({rewarded: reward({rewarded: false, reason: 'no_ad'}, 'SDK_GAME_START'), banner: play('SDK_GAME_PAUSE', 'SDK_GAME_START')}, {after: 5000});
  await rew(skipped);
  assert.equal((await full(skipped)).pop(), 'close:true', 'ролик не открылся: реклама между раскладами не отменяется');
});

test('чужое SDK_GAME_START во время загрузки ролика показ не обрывает', async () => {
  const b = await boot(), done = rew(b);
  b.emit('SDK_GAME_START');
  await sleep(FAST.tail + 30);
  b.emit('SDK_GAME_PAUSE'); b.emit('SDK_GAME_START');
  b.answer({rewarded: true, reason: 'completed'});
  assert.deepEqual(await done, ['pause', 'open', 'resume', 'rewarded', 'close:true']);
});

test('кнопки за ролик: видны, только пока rewardedReady() отвечает true; во время показа не дёргаются', async () => {
  let ready = false;
  const b = await boot({ready: () => ready, banner: play('SDK_GAME_PAUSE', 'SDK_GAME_START')});
  assert.deepEqual([b.sdk.uzorello.ads, b.offers], [false, []]);
  ready = true; b.shim.check();
  ready = false; b.shim.check(); b.shim.check();
  ready = true; b.shim.check();
  assert.deepEqual(b.offers, [true, false, true]);
  const p = full(b);
  ready = false; b.shim.check();
  assert.deepEqual(b.offers, [true, false, true], 'идёт показ: ответ «занято» игре не передаётся');
  ready = true;
  await p;
  await sleep(5);
  assert.deepEqual(b.offers, [true, false, true]);
});

test('SDK_GAME_PAUSE и SDK_GAME_START вне показа: пауза и продолжение, без повторов; лишние события не мешают', async () => {
  const {emit, ev, shim} = await boot();
  emit('SDK_GAME_START');
  emit('SDK_GAME_PAUSE'); emit('SDK_GAME_PAUSE'); emit('SDK_GAME_START'); emit('SDK_GAME_START');
  for (const n of ['STARTED', 'COMPLETE', 'SKIPPED', 'CLICK', 'AD_ERROR', 'AD_CANCELED', 'SDK_REWARDED_GRANTED', 'SDK_REWARDED_SKIPPED', '', undefined]) emit(n);
  shim.onEvent(null); shim.onEvent(undefined);
  assert.deepEqual(ev, ['pause', 'resume']);
});

test('пауза вне показа не остаётся навсегда: предел и касание игры', async () => {
  const a = await boot({}, {limit: 60});
  a.emit('SDK_GAME_PAUSE');
  await until(() => a.ev.length === 2, 'предел паузы');
  assert.deepEqual(a.ev, ['pause', 'resume']);
  const b = await boot({}, {touch: 60});
  b.emit('SDK_GAME_PAUSE'); b.shim.touch();
  assert.deepEqual(b.ev, ['pause'], 'касание в первые мгновения паузу не снимает');
  await sleep(80); b.shim.touch();
  assert.deepEqual(b.ev, ['pause', 'resume']);
});

test('пауза началась до подписки игры: звук выключен, игра узнаёт о паузе, потом всё возвращается', async () => {
  const b = rig(), sdk = await b.shim.init();
  b.emit('SDK_GAME_PAUSE');
  assert.deepEqual(b.mutes, [true]);
  const ev = [];
  sdk.on('game_api_pause', () => ev.push('pause')); sdk.on('game_api_resume', () => ev.push('resume'));
  await sleep(5);
  b.emit('SDK_GAME_START');
  assert.deepEqual([ev, b.mutes], [['pause', 'resume'], [true, false]]);
});

const src = readFileSync(root + 'index.html', 'utf8');
const read = f => readFileSync((f.startsWith('dist/') ? built : root) + f, 'utf8');
const from = src.indexOf('\nPF = (() => {'), to = src.indexOf('/*</pf>*/', from);
assert.ok(from > 0 && to > from, 'слой площадки в index.html не найден');
const PF_CODE = src.slice(from, to);
async function layer(b) {
  const PF = new Function('window', 'navigator', 'let PF;' + PF_CODE + ';return PF;')({YaGames: {init: b.shim.init}}, {onLine: true});
  const pauses = [];
  PF.onPause((on, why) => pauses.push((on ? 'pause:' : 'resume:') + why));
  await PF.init();
  return {PF, pauses};
}

test('GameMonetize + PF: игра стартует без SDK, показ, награда, ранний выход, показа нет, пауза площадки', async () => {
  const cold = rig(), C = await within(layer(cold), 100, 'игра ждёт SDK');
  assert.deepEqual([C.PF.on, C.PF.ads, C.PF.lang, C.PF.gap, C.PF.patience.full, C.PF.patience.rew], [true, false, 'en', undefined, 9000, 30000]);
  assert.equal(await C.PF.fullscreen(), false);
  assert.equal(await C.PF.rewarded(), 'error');
  assert.deepEqual(cold.shown(), []);

  const a = rig({banner: play('SDK_GAME_PAUSE', 'STARTED', 'SDK_GAME_START')}); a.emit('SDK_READY'); await sleep(2);
  const A = await layer(a);
  assert.equal(A.PF.ads, true);
  assert.equal(await A.PF.fullscreen(), true);
  assert.deepEqual(A.pauses, ['pause:pf', 'pause:ad', 'resume:pf', 'resume:ad']);
  a.emit('SDK_GAME_PAUSE'); a.emit('SDK_GAME_START');
  assert.deepEqual(A.pauses.slice(4), ['pause:pf', 'resume:pf']);

  const b = rig({rewarded: reward({rewarded: true, reason: 'completed'}, 'SDK_GAME_PAUSE', 'STARTED', 'SDK_REWARDED_GRANTED', 'SDK_GAME_START')}); b.emit('SDK_READY'); await sleep(2);
  assert.equal(await (await layer(b)).PF.rewarded(), 'rewarded');
  const c = rig({rewarded: reward({rewarded: false, reason: 'skipped'}, 'SDK_GAME_PAUSE', 'STARTED', 'SDK_GAME_START')}); c.emit('SDK_READY'); await sleep(2);
  assert.equal(await (await layer(c)).PF.rewarded(), 'closed');
  const d = rig({rewarded: reward({rewarded: false, reason: 'no_ad'}, 'SDK_GAME_START'), banner: play('SDK_GAME_START')}); d.emit('SDK_READY'); await sleep(2);
  const D = await layer(d);
  assert.equal(await D.PF.rewarded(), 'error');
  assert.equal(await D.PF.fullscreen(), false);
  assert.deepEqual(D.pauses, []);
});

test('GameMonetize + PF: видео досмотрено после срока ожидания игры — награда приходит поздним путём и один раз', async () => {
  const b = rig({}, {wait: 2000}); b.emit('SDK_READY'); await sleep(2);
  const {PF} = await layer(b);
  PF.patience.rew = 40;
  let late = 0; PF.onLateReward(() => late++);
  assert.equal(await PF.rewarded(), 'error');
  b.emit('SDK_GAME_PAUSE'); b.emit('SDK_GAME_START');
  b.answer({rewarded: true, reason: 'completed'}); b.answer({rewarded: true, reason: 'completed'});
  await until(() => late > 0, 'поздняя награда');
  await sleep(60);
  assert.equal(late, 1);
});

test('язык: по умолчанию английский, выбор игрока сильнее, русский и португальский остаются', () => {
  assert.equal(P.langOf({url: null, saved: null, sdk: 'en', nav: 'en'}), 'en');
  assert.equal(P.langOf({url: null, saved: null, sdk: '', nav: 'en'}), 'en', 'SDK не ответил: всё равно английский');
  assert.equal(P.langOf({url: null, saved: 'ru', sdk: 'en', nav: 'en'}), 'ru');
  assert.equal(P.langOf({url: null, saved: 'pt', sdk: 'en', nav: 'en'}), 'pt');
  for (const l of ['ru', 'en', 'pt']) assert.ok(P.TXT[l] && P.TXT[l].game, l);
});

function pageRig(extra) {
  const code = read('tools/sdk-gamemonetize.js'), on = {}, doc = {}, sent = [], focus = [];
  const win = Object.assign({SDK_OPTIONS: {gameId: 'x', autoAd: false}, navigator: {language: 'ru-RU'}, setTimeout, clearTimeout, setInterval: () => 0, CustomEvent,
    dispatchEvent(e) { sent.push(e.type + ':' + e.detail.on); return true; }, addEventListener: (n, f) => { on[n] = f; }, focus() { focus.push(1); },
    document: {hasFocus: () => false, addEventListener: (n, f) => { doc[n] = f; }, getElementById: () => null}}, extra);
  win.window = win; vm.runInNewContext(code, win);
  return {win, on, doc, sent, focus};
}

test('в странице: onEvent дописан в SDK_OPTIONS, язык английский при русском браузере, события доходят до игры', async () => {
  const {win, sent} = pageRig({sdk: {showBanner() {}, showRewarded: () => new Promise(() => {}), rewardedReady: () => true}});
  assert.equal(typeof win.SDK_OPTIONS.onEvent, 'function');
  assert.deepEqual([win.SDK_OPTIONS.gameId, win.SDK_OPTIONS.autoAd], ['x', false]);
  assert.equal(win.__gamemonetizeShim, undefined);
  const sdk = await win.YaGames.init();
  assert.equal(sdk.environment.i18n.lang, 'en');
  win.SDK_OPTIONS.onEvent({name: 'SDK_GAME_PAUSE'});
  win.SDK_OPTIONS.onEvent({name: 'SDK_GAME_START'});
  win.SDK_OPTIONS.onEvent({name: 'SDK_READY'});
  await sleep(5);
  assert.deepEqual(sent, ['uzorello:mute:true', 'uzorello:mute:false', 'uzorello:ads:true']);
  const bare = {document: {}}; bare.window = bare; vm.runInNewContext(read('tools/sdk-gamemonetize.js'), bare);
  assert.equal(bare.YaGames, undefined, 'без SDK_OPTIONS переходник молчит');
});

test('в странице: тег SDK не загрузился — показов нет; нажатие отдаёт рамке фокус клавиатуры и обновляет кнопки за видео', async () => {
  let ready = true;
  const {win, on, doc, sent, focus} = pageRig({sdk: {showBanner() {}, showRewarded: () => new Promise(() => {}), rewardedReady: () => ready}});
  await win.YaGames.init();
  win.SDK_OPTIONS.onEvent({name: 'SDK_READY'});
  await sleep(5);
  ready = false;
  doc.pointerdown({target: null});
  assert.deepEqual([sent, focus.length], [['uzorello:ads:true', 'uzorello:ads:false'], 1]);
  ready = true;
  doc.pointerdown({target: null});
  on.error({target: {id: 'другой'}});
  assert.equal(sent.length, 3);
  on.error({target: {id: 'gamemonetize-sdk'}});
  assert.deepEqual(sent.slice(2), ['uzorello:ads:true', 'uzorello:ads:false']);
});

const zipList = f => execFileSync('unzip', ['-Z1', built + f], {encoding: 'utf8'}).trim().split('\n').filter(x => !x.endsWith('/')).sort();
const ws = readdirSync(root + 'ws').filter(f => f.endsWith('.webp')).map(f => 'ws/' + f);
const build = (args = [], env = {}) => {
  const e = Object.assign({}, process.env, env); if (!('GAMEMONETIZE_GAME_ID' in env)) delete e.GAMEMONETIZE_GAME_ID;
  return spawnSync('node', ['tools/build-gamemonetize.mjs', ...args], {cwd: root, env: e, encoding: 'utf8'});
};

test('сборка GameMonetize: настройки, переходник и загрузчик SDK раньше игры; английские язык и заголовок; лишнего и чужого нет; исходник цел', () => {
  const before = read('index.html'), r = build(['--dev']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /uzorello-gamemonetize-NO-ID\.zip/);
  assert.match(r.stderr, /загружать нельзя/);
  const out = read('dist/gamemonetize/index.html'), at = s => { const i = out.indexOf(s); assert.ok(i >= 0, 'нет ' + s); return i; };
  const order = [at('window.SDK_OPTIONS={"gameId":"GAMEMONETIZE_GAME_ID_NOT_SET","autoAd":false}'), at('root.YaGames = {init: shim.init}'),
    at('js.src="https://api.gamemonetize.com/sdk.js"'), at('PF = (() => {')];
  assert.deepEqual(order, order.slice().sort((a, b) => a - b));
  assert.equal(out.split('api.gamemonetize.com').length, 2, 'SDK подключён один раз');
  assert.ok(out.includes('"gamemonetize-sdk"') && out.includes('<html lang="en"') && out.includes('<title>Uzorello</title>'));
  assert.ok(out.includes("const navLangs = () => 'en';") && !out.includes('navigator.language'), 'язык браузера на выбор языка не влияет');
  assert.ok(out.includes("if (outcome === 'error') { if (card) live.textContent = t('adFree'); else setTip({ k: 'ad', text: t('adFree') }); return; }\ngo();") && !/help is free|выдана бесплатно|ajuda é de graça/.test(out), 'без досмотренного видео помощь не выдаётся');
  assert.ok(out.includes("document.title = LANG === 'en' ? 'Uzorello' : P.TXT[LANG].game;"), 'английский заголовок страницы и после запуска игры — Uzorello');
  assert.ok(out.includes('PF.ads = on; adMarks();'), 'кнопки за видео возвращаются, когда SDK снова готов');
  for (const s of ['__tiles', 'build-check', '<debug>', 'mock-gamemonetize', '__mock', 'GD_OPTIONS', 'gdsdk', 'main.min.js', 'PokiSDK', 'poki-sdk', 'vkBridge', 'GamePix',
    'crazygames-sdk', 'src="/sdk.js"', 'mc.yandex', 'UZORELLO_YM_ID=', 'UZORELLO_IAP=', 'offers.json', 'rate.js', 'preconnect', 'dns-prefetch', '<iframe', '/*', '<!--']) {
    assert.ok(!out.includes(s), 'лишнее: ' + s);
  }
  assert.ok(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/.test(out), 'своих сетевых запросов нет');
  const urls = [...new Set(out.match(/(?:https?:|wss?:)\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"'`<>)]*/gi))].sort();
  assert.deepEqual(urls, ['http://www.w3.org/2000/svg', 'https://api.gamemonetize.com/sdk.js']);
  for (const m of out.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
  assert.equal(read('index.html'), before, 'исходник не изменён');
  assert.ok(!existsSync(built + 'dist/uzorello-gamemonetize.zip'));
  assert.deepEqual(zipList('dist/uzorello-gamemonetize-NO-ID.zip'), ['icon-192.png', 'index.html', ...ws].sort());
  assert.ok(readFileSync(built + 'dist/uzorello-gamemonetize-NO-ID.zip').length < 70 * 1024 * 1024);
  const d = read('dist/gamemonetize-dev/index.html');
  assert.ok(d.includes('src="sdk-gamemonetize.js"') && d.includes('js.src="mock-gamemonetize.js"') && !d.includes('api.gamemonetize.com'));
  assert.ok(existsSync(built + 'dist/gamemonetize-dev/sdk-gamemonetize.js') && existsSync(built + 'dist/gamemonetize-dev/mock-gamemonetize.js'));
});

test('идентификатор GameMonetize: переменная, ключ главнее, предупреждения нет; странный не принимается; старые архивы убираются', () => {
  const A = 'Game_id-1', B = 'b'.repeat(32);
  let r = build([], {GAMEMONETIZE_GAME_ID: A});
  assert.equal(r.status, 0, r.stderr); assert.equal(r.stderr, '');
  assert.ok(read('dist/gamemonetize/index.html').includes(`"gameId":"${A}"`));
  assert.ok(existsSync(built + 'dist/uzorello-gamemonetize.zip') && !existsSync(built + 'dist/uzorello-gamemonetize-NO-ID.zip'), 'с идентификатором архив один и с обычным именем');
  r = build(['--game-id=' + B], {GAMEMONETIZE_GAME_ID: A});
  assert.ok(read('dist/gamemonetize/index.html').includes(`"gameId":"${B}"`));
  for (const bad of ['"><script>', 'a b', 'a.b', 'я', 'a'.repeat(65)]) assert.notEqual(build(['--game-id=' + bad]).status, 0, bad);
  for (const key of ['--ym=12345', '--iap', '--basic', '--нет']) assert.notEqual(build([key]).status, 0, key);
  assert.ok(read('dist/gamemonetize/index.html').includes(`"gameId":"${B}"`), 'неудачная сборка прежнюю не портит');
  assert.equal(build().status, 0);
  assert.ok(!existsSync(built + 'dist/uzorello-gamemonetize.zip') && existsSync(built + 'dist/uzorello-gamemonetize-NO-ID.zip'), 'без идентификатора прежний архив убран');
});

test('обычные сборки о GameMonetize не знают: в исходнике и в сборках других площадок его нет', () => {
  assert.ok(!/gamemonetize|SDK_OPTIONS/i.test(src));
  for (const f of ['build-lib.mjs', 'build-yandex.mjs', 'build-vk.mjs', 'build-poki.mjs', 'build-cg.mjs', 'build-gd.mjs', 'build-gamepix.mjs', 'stamp.mjs']) assert.ok(!/gamemonetize/i.test(read('tools/' + f)), f);
});

test('переходник и макет GameMonetize можно встроить: нет закрывающего тега скрипта, есть строгий режим', () => {
  for (const f of ['tools/sdk-gamemonetize.js', 'tools/mock-gamemonetize.js']) { const s = read(f); assert.ok(!/<\/script/i.test(s) && s.includes("'use strict'"), f); }
});
