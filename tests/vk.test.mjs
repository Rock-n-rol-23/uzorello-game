import {test} from 'node:test';
import assert from 'node:assert/strict';

globalThis.__shimTest = true;
await import('../tools/sdk-vk.js');
const make = globalThis.__vkShim;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const within = (p, ms, text) => Promise.race([p, sleep(ms).then(() => { throw new Error(text); })]);

/* поддельный VK Bridge: хранилище в памяти, журнал вызовов, настраиваемые ответы.
   b.mute = true: площадка перестаёт отвечать (как свёрнутое приложение VK), вызовы повисают */
function fake(o = {}) {
  const store = o.store || {}, log = [], subs = [];
  let sets = 0;
  const b = {
    store, log, mute: false,
    emit(type) { subs.forEach(fn => fn({detail: {type}})); },
    subscribe(fn) { subs.push(fn); },
    send(name, p) {
      log.push([name, p]);
      if (b.mute) return new Promise(() => {});
      if (name === 'VKWebAppInit') return o.init === 'hang' ? new Promise(() => {}) : Promise.resolve({result: true});
      if (name === 'VKWebAppStorageGet') {
        if (o.getFail) return Promise.reject(new Error('нет сети'));
        return Promise.resolve({keys: p.keys.map(key => ({key, value: store[key] || ''}))});
      }
      if (name === 'VKWebAppStorageSet') {
        sets++;
        if (o.failAt && sets >= o.failAt) return Promise.reject(new Error('обрыв'));
        assert.ok(p.value.length <= 2000, 'кусок не длиннее 2000 знаков');
        assert.match(p.key, /^[a-zA-Z0-9_-]{1,100}$/);
        assert.match(p.value, /^[a-zA-Z0-9_.-]*$/);
        store[p.key] = p.value;
        return Promise.resolve({result: true});
      }
      if (name === 'VKWebAppCheckNativeAds') return o.checkMs ? sleep(o.checkMs).then(() => ({result: true})) : o.check === 'throw' ? Promise.reject(new Error('x')) : Promise.resolve({result: o.check !== false});
      if (name === 'VKWebAppShowNativeAds') return sleep(o.showMs || 0).then(() => { if (o.show === 'throw') throw new Error('x'); return {result: o.show !== false}; });
      if (name === 'VKWebAppShowOrderBox') return o.pay === false ? Promise.reject(new Error('окно оплаты закрыто')) : Promise.resolve({success: true});
      return Promise.reject(new Error('неизвестный вызов ' + name));
    }
  };
  if (o.standalone !== undefined) b.isStandalone = () => o.standalone;
  return b;
}
const FAST = {gap: 0, per: 0, urgent: 0, adGap: 0, quick: 60, timeout: 400, init: 400};
const boot = async (b, opt) => { const sdk = await make(b, Object.assign({}, FAST, opt)).init(); return {sdk, player: await sdk.getPlayer()}; };
const names = b => b.log.map(x => x[0]);
const sets = b => b.log.filter(x => x[0] === 'VKWebAppStorageSet').map(x => x[1].key);
const fresh = async store => (await boot(fake({store}))).player.getData();
/* показ рекламы → список событий в порядке прихода */
const show = (sdk, kind) => new Promise(res => {
  const ev = [];
  sdk.adv[kind]({callbacks: {
    onOpen() { ev.push('open'); }, onRewarded() { ev.push('rewarded'); },
    onError(e) { ev.push(e && e.unopened ? 'error:unopened' : 'error'); }, onClose(shown) { ev.push('close:' + shown); res(ev); }
  }});
});

test('запуск: VKWebAppInit уходит, язык берётся из адреса', async () => {
  const b = fake();
  const sdk = await make(b, {search: '?vk_user_id=1&vk_language=en&sign=x'}).init();
  assert.deepEqual(names(b), ['VKWebAppInit']);
  assert.equal(sdk.environment.i18n.lang, 'en');
  /* VK язык не передал: переходник его не выдумывает — игра возьмёт язык браузера */
  assert.equal((await make(fake(), {}).init()).environment.i18n.lang, '');
});

test('страница открыта не в VK или VK молчит: запуск отклоняется, игра пойдёт без площадки', async () => {
  const alone = fake({standalone: true});
  await assert.rejects(make(alone, FAST).init());
  assert.deepEqual(names(alone), [], 'к площадке даже не обращались');
  await (await boot(fake({standalone: false}))).player.getData();
  const t = Date.now();
  await assert.rejects(make(fake({init: 'hang'}), Object.assign({}, FAST, {init: 80})).init());
  assert.ok(Date.now() - t >= 70 && Date.now() - t < 350);
});

test('пустое облако читается как пустая запись одним вызовом', async () => {
  const b = fake(), {player} = await boot(b);
  assert.deepEqual(await player.getData(), {});
  assert.equal(names(b).filter(n => n === 'VKWebAppStorageGet').length, 1);
});

test('запись и чтение сходятся: кириллица, длинная запись на много кусков', async () => {
  const b = fake(), {player} = await boot(b);
  await player.getData();
  const rec = {v: 1, best: 4210, name: 'узор «редкий» 🌸', hist: Array.from({length: 900}, (_, i) => ['2026-12-' + i, i * 37])};
  await player.setData(rec, true);
  const chunks = Object.keys(b.store).filter(k => /^uz_a\d+$/.test(k)).length;
  assert.ok(chunks > 4, 'запись заняла больше четырёх кусков: ' + chunks);
  assert.deepEqual(await fresh(b.store), rec);
});

test('наборы кусков чередуются, заголовок пишется последним, номер записи растёт', async () => {
  const b = fake(), {player} = await boot(b);
  await player.getData();
  await player.setData({n: 1}, true);
  await player.setData({n: 2}, true);
  await player.setData({n: 3}, true);
  assert.deepEqual(sets(b), ['uz_a0', 'uz_a', 'uz_b0', 'uz_b', 'uz_a0', 'uz_a']);
  assert.match(b.store.uz_a, /^1\.3\./);
  assert.match(b.store.uz_b, /^1\.2\./);
  assert.deepEqual(await fresh(b.store), {n: 3});
});

test('оборванная запись не портит прежнюю', async () => {
  const b = fake(), {player} = await boot(b);
  await player.getData();
  const big = n => ({n, pad: 'x'.repeat(5000)});
  await player.setData(big(1), true);
  /* вторая запись обрывается на втором куске */
  const second = await boot(fake({store: b.store, failAt: 2}));
  await second.player.getData();
  await assert.rejects(second.player.setData(big(2), true));
  assert.deepEqual(await fresh(b.store), big(1));
});

test('два устройства: запись отставшего устройства, оборванная на середине, не уносит прогресс', async () => {
  const store = {}, big = n => ({n, pad: 'y'.repeat(5000)});
  /* B открыт раньше всех и долго молчит */
  const B = await boot(fake({store, failAt: 2}));
  await B.player.getData();
  const A = await boot(fake({store}));
  await A.player.getData();
  await A.player.setData(big(1), true);
  await A.player.setData(big(2), true);
  /* B просыпается и начинает писать; его запись обрывается на втором куске */
  await assert.rejects(B.player.setData(big(7), true));
  assert.deepEqual(await fresh(store), big(2), 'новое устройство видит последнюю целую запись');
  /* новое устройство с пустой записью тоже ничего не затирает: целая запись остаётся читаемой */
  const C = await boot(fake({store, failAt: 2}));
  await C.player.getData();
  await assert.rejects(C.player.setData(big(0), true));
  assert.deepEqual(await fresh(store), big(2));
});

test('набор с испорченными кусками пропускается, читается другой; оба испорчены — пустая запись', async () => {
  const b = fake(), {player} = await boot(b);
  await player.getData();
  await player.setData({n: 1}, true);
  await player.setData({n: 2}, true);
  const badNew = Object.assign({}, b.store, {uz_b0: b.store.uz_b0.slice(0, -2) + 'zz'});
  assert.deepEqual(await fresh(badNew), {n: 1});
  assert.deepEqual(await fresh(Object.assign({}, badNew, {uz_a0: 'чепуха'})), {});
  assert.deepEqual(await fresh({uz_a: 'чепуха', uz_b: '1.x.1.4.q'}), {});
});

test('новейший набор испорчен: следующая запись не идёт поверх единственной целой копии', async () => {
  const b = fake(), {player} = await boot(b);
  await player.getData();
  const big = n => ({n, pad: 'z'.repeat(5000)});
  await player.setData(big(1), true);
  await player.setData(big(2), true);
  /* в новейшем наборе (b) испорчен кусок: целой осталась только запись в наборе a */
  const store = Object.assign({}, b.store, {uz_b0: b.store.uz_b0.slice(0, -2) + 'zz'});
  const dev = await boot(fake({store, failAt: 2}));
  assert.deepEqual(await dev.player.getData(), big(1));
  await assert.rejects(dev.player.setData(big(3), true));
  assert.deepEqual(await fresh(store), big(1), 'оборванная запись легла в испорченный набор, целая копия на месте');
  /* и после удачной записи следующая оборванная её не трогает */
  const ok = await boot(fake({store}));
  await ok.player.getData();
  await ok.player.setData(big(4), true);
  const again = await boot(fake({store, failAt: 2}));
  await again.player.getData();
  await assert.rejects(again.player.setData(big(5), true));
  assert.deepEqual(await fresh(store), big(4));
});

test('сообщение о возвращении потерялось: касание или видимая страница снимают паузу и отпускают запись', async () => {
  const listeners = {}, doc = {hidden: false, addEventListener(type, fn) { listeners[type] = fn; }};
  globalThis.document = doc;
  try {
    for (const wake of ['pointerdown', 'visibilitychange']) {
      const b = fake(), {sdk, player} = await boot(b, {gap: 5000});
      const ev = [];
      sdk.on('game_api_pause', () => ev.push('pause'));
      sdk.on('game_api_resume', () => ev.push('resume'));
      await player.getData();
      await player.setData({n: 1}, true);
      b.emit('VKWebAppViewHide');
      const p = player.setData({n: 2}, true);
      await sleep(60);
      listeners[wake]();
      await within(p, 300, wake + ': запись не ушла');
      listeners[wake]();
      assert.deepEqual(ev, ['pause', 'resume'], wake);
    }
  } finally { delete globalThis.document; }
});

test('оборванные записи не учащают обращения к хранилищу', async () => {
  const b = fake({failAt: 1}), {player} = await boot(b, {gap: 0, per: 40});
  await player.getData();
  const rec = {pad: 'x'.repeat(4000)};
  await assert.rejects(player.setData(rec, true));
  const t = Date.now();
  await assert.rejects(player.setData(rec, true));
  assert.ok(Date.now() - t >= 40 * 5 - 15, 'вторая попытка ждала ' + (Date.now() - t) + ' мс');
});

test('ошибка чтения отдаётся игре как ошибка, а не как пустое облако', async () => {
  const {player} = await boot(fake({getFail: true}));
  await assert.rejects(player.getData());
});

test('хранилище замолчало: запись отклоняется по сроку, следующая проходит', async () => {
  const b = fake(), {player} = await boot(b, {timeout: 80});
  await player.getData();
  b.mute = true;
  const t = Date.now();
  await assert.rejects(player.setData({n: 1}, true));
  assert.ok(Date.now() - t < 350, 'отказ пришёл по сроку');
  await assert.rejects(player.getData());
  b.mute = false;
  await within(player.setData({n: 2}, true), 300, 'следующая запись не ушла');
  assert.deepEqual(await fresh(b.store), {n: 2});
});

test('частые просьбы записать сливаются: уходит последняя запись', async () => {
  const b = fake(), {player} = await boot(b, {gap: 60});
  await player.getData();
  await player.setData({n: 0}, true);
  await Promise.all([1, 2, 3, 4, 5].map(n => player.setData({n}, true)));
  assert.equal(sets(b).filter(k => /^uz_[ab]$/.test(k)).length, 2, 'пять просьб подряд дали одну запись');
  assert.deepEqual(await fresh(b.store), {n: 5});
});

test('чем больше кусков в записи, тем реже она уходит: не больше 800 вызовов в час', async () => {
  const b = fake(), {player} = await boot(b, {gap: 0, per: 40});
  await player.getData();
  const rec = {pad: 'x'.repeat(4000)}, before = b.log.length;
  await player.setData(rec, true);
  const calls = b.log.length - before;
  assert.equal(calls, 5, 'чтение заголовков, три куска, заголовок');
  const t = Date.now();
  await player.setData(rec, true);
  assert.ok(Date.now() - t >= 40 * calls - 15, 'вторая запись ждала ' + (Date.now() - t) + ' мс при ' + calls + ' вызовах');
});

test('свернули приложение VK: пауза, запись ждёт возвращения и уходит сразу после него', async () => {
  const b = fake(), {sdk, player} = await boot(b, {gap: 5000});
  const ev = [];
  sdk.on('game_api_pause', () => ev.push('pause'));
  sdk.on('game_api_resume', () => ev.push('resume'));
  await player.getData();
  await player.setData({n: 1}, true);
  b.emit('VKWebAppViewHide');
  b.mute = true;
  const before = b.log.length, p = player.setData({n: 2}, true);
  await sleep(80);
  assert.equal(b.log.length, before, 'свёрнутой площадке ничего не отправлено');
  b.mute = false;
  b.emit('VKWebAppViewRestore');
  await within(p, 300, 'после возвращения запись не ушла');
  assert.deepEqual(ev, ['pause', 'resume']);
  assert.deepEqual(await fresh(b.store), {n: 2});
});

test('запись, которую сворачивание застало в пути, не останавливает следующие', async () => {
  const b = fake(), {player} = await boot(b, {timeout: 80});
  await player.getData();
  b.mute = true;
  const stuck = player.setData({n: 1}, true);
  await sleep(10);
  b.emit('VKWebAppViewHide');
  await assert.rejects(stuck);
  const p = player.setData({n: 2}, true);
  b.mute = false;
  b.emit('VKWebAppViewRestore');
  await within(p, 300, 'после возвращения запись не ушла');
  assert.deepEqual(await fresh(b.store), {n: 2});
});

test('показ между раскладами: проверка, показ, закрытие', async () => {
  const b = fake(), {sdk} = await boot(b);
  assert.deepEqual(await show(sdk, 'showFullscreenAdv'), ['open', 'close:true']);
  assert.deepEqual(b.log.slice(1), [['VKWebAppCheckNativeAds', {ad_format: 'interstitial'}], ['VKWebAppShowNativeAds', {ad_format: 'interstitial'}]]);
});

test('ролик за награду: награда только после показа, без подмены на обычную рекламу', async () => {
  const b = fake(), {sdk} = await boot(b);
  assert.deepEqual(await show(sdk, 'showRewardedVideo'), ['open', 'rewarded', 'close:true']);
  assert.deepEqual(b.log.slice(1), [['VKWebAppCheckNativeAds', {ad_format: 'reward', use_waterfall: false}], ['VKWebAppShowNativeAds', {ad_format: 'reward', use_waterfall: false}]]);
});

test('рекламы нет: награды нет, игра получает отказ без открытия', async () => {
  assert.deepEqual(await show((await boot(fake({check: false}))).sdk, 'showRewardedVideo'), ['error', 'close:false']);
  assert.deepEqual(await show((await boot(fake({check: 'throw'}))).sdk, 'showRewardedVideo'), ['error', 'close:false']);
});

test('показ сорвался или сразу ответил отказом: игре сообщается, что открытия не было', async () => {
  assert.deepEqual(await show((await boot(fake({show: 'throw'}))).sdk, 'showRewardedVideo'), ['open', 'error:unopened', 'close:false']);
  assert.deepEqual(await show((await boot(fake({show: false}))).sdk, 'showRewardedVideo'), ['open', 'error:unopened', 'close:false']);
  assert.deepEqual(await show((await boot(fake({show: 'throw'}))).sdk, 'showFullscreenAdv'), ['open', 'error:unopened', 'close:false']);
});

test('ролик закрыт раньше времени: открывался, награды нет', async () => {
  assert.deepEqual(await show((await boot(fake({show: false, showMs: 120}))).sdk, 'showRewardedVideo'), ['open', 'close:false']);
});

test('ответ о рекламе опоздал: показ не начинается — игра уже ушла дальше', async () => {
  const b = fake({checkMs: 120}), {sdk} = await boot(b, {adWait: 60, rewWait: 60});
  assert.deepEqual(await show(sdk, 'showFullscreenAdv'), ['error', 'close:false']);
  assert.deepEqual(await show(sdk, 'showRewardedVideo'), ['error', 'close:false']);
  assert.equal(names(b).includes('VKWebAppShowNativeAds'), false, 'показ всё же запрошен');
  /* ответ в срок — показ идёт */
  const ok = fake({checkMs: 20}), q = await boot(ok, {adWait: 200});
  assert.deepEqual(await show(q.sdk, 'showFullscreenAdv'), ['open', 'close:true']);
});
test('показ шёл и оборвался: как закрытый раньше времени, награды нет; оборвался сразу — открытия не было', async () => {
  const slow = await boot(fake({show: 'throw', showMs: 150}));
  assert.deepEqual(await show(slow.sdk, 'showRewardedVideo'), ['open', 'close:false']);
  const fast = await boot(fake({show: 'throw'}));
  assert.deepEqual(await show(fast.sdk, 'showRewardedVideo'), ['open', 'error:unopened', 'close:false']);
});
test('показ между раскладами не идёт сразу после другого показа, ролик за награду идёт', async () => {
  const b = fake(), {sdk} = await boot(b, {adGap: 5000});
  assert.deepEqual(await show(sdk, 'showRewardedVideo'), ['open', 'rewarded', 'close:true']);
  const before = b.log.length;
  assert.deepEqual(await show(sdk, 'showFullscreenAdv'), ['error', 'close:false']);
  assert.equal(b.log.length, before, 'к площадке не обращались');
  assert.deepEqual(await show(sdk, 'showRewardedVideo'), ['open', 'rewarded', 'close:true']);
});

test('покупки: без товаров в каталоге их нет — игра покупку не предложит', async () => {
  const {sdk} = await boot(fake());
  await assert.rejects(sdk.getPayments());
});

test('покупки: каталог от сборки, покупка через окно VK, купленное помнится в хранилище VK', async () => {
  const b = fake(), {sdk} = await boot(b, {items: [{id: 'noAds', price: '15 голосов'}, {id: 'плохой id'}, null]});
  const pay = await sdk.getPayments();
  assert.deepEqual(await pay.getCatalog(), [{id: 'noAds', price: '15 голосов'}], 'товары с непригодным идентификатором отброшены');
  assert.deepEqual(await pay.getPurchases(), []);
  await assert.rejects(pay.purchase({id: 'другое'}), 'товара нет в каталоге');
  assert.deepEqual(await pay.purchase({id: 'noAds'}), {productID: 'noAds'});
  assert.deepEqual(b.log.find(x => x[0] === 'VKWebAppShowOrderBox')[1], {type: 'item', item: 'noAds'});
  assert.equal(b.store.uz_buy, 'noAds');
  assert.deepEqual(await pay.getPurchases(), [{productID: 'noAds'}]);
  /* другое устройство того же игрока: купленное читается из хранилища VK */
  const again = await (await boot(fake({store: b.store}), {items: [{id: 'noAds'}]})).sdk.getPayments();
  assert.deepEqual(await again.getPurchases(), [{productID: 'noAds'}]);
});

test('покупки: окно оплаты закрыто — покупки нет, в хранилище ничего не пишется', async () => {
  const b = fake({pay: false}), pay = await (await boot(b, {items: [{id: 'noAds'}]})).sdk.getPayments();
  await assert.rejects(pay.purchase({id: 'noAds'}));
  assert.equal(b.store.uz_buy, undefined); assert.deepEqual(await pay.getPurchases(), []);
});
