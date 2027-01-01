/* Макет SDK Яндекс Игр для проверки в браузере. В архив для площадки не попадает:
   его кладёт рядом с игрой только `node tools/build-yandex.mjs --dev` (файл sdk.js в dist/yandex-dev).

   Настройки: localStorage['mock-sdk'] = JSON
     init:  'ok' | 'hang' | 'fail' | 'late'   запуск SDK: сразу / не отвечает / ошибка / отвечает через 6 с (позже, чем игра ждёт)
     ads:   'ok' | 'fail' | 'close' | 'skip' | 'silent' | 'late'
            показ: идёт до конца / ошибка / площадке нечего показать / открыт и закрыт раньше времени (награды нет) /
            площадка молчит / открывается через 1,5 с
     cloud: 'ok' | 'fail' | 'slow'            облако: работает / ошибка / ответ через 6 с
     lang:  'ru'                              язык игрока по данным площадки
     pay:   'ok' | 'none' | 'fail'            покупки: товар noAds есть / каталог пуст / окно оплаты закрыто без покупки
     adMs:  1200                              сколько длится показ
   Облако лежит в localStorage['mock-cloud'], купленное — в localStorage['mock-buy']. Журнал вызовов: window.__mock.log.
   __mock.hang = n: следующие n чтений облака не отвечают. */
(function () {
  const ls = window.localStorage;
  const rd = k => { try { return ls.getItem(k); } catch (e) { return null; } };
  const wr = (k, v) => { try { ls.setItem(k, v); } catch (e) {} };
  let cfg = {};
  try { cfg = JSON.parse(rd('mock-sdk') || '{}') || {}; } catch (e) {}
  const opt = Object.assign({init: 'ok', ads: 'ok', cloud: 'ok', lang: 'ru', pay: 'ok', adMs: 1200}, cfg);
  const log = [], handlers = {};
  const emit = name => (handlers[name] || []).slice().forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
  const later = (ms, fn) => setTimeout(fn, ms);

  /* плашка вместо показа: стоит на странице игры, как окно показа у площадки */
  function plate(text, ms, done) {
    const el = document.createElement('div');
    el.id = 'mock-ad';
    el.textContent = text;
    el.style.cssText = 'position:fixed;inset:0;z-index:99999;display:grid;place-items:center;padding:16px;text-align:center;background:rgba(0,0,0,.86);color:#fff;font:600 20px system-ui,sans-serif';
    document.body.appendChild(el);
    later(ms, () => { el.remove(); done(); });
  }
  function ad(kind, cb) {
    cb = cb || {};
    log.push(kind === 'rew' ? 'adv.rew' : 'adv.full');
    __mock.ads.push({kind, at: Date.now()});
    if (opt.ads === 'fail') { later(60, () => { cb.onError && cb.onError(new Error('макет: показ не загрузился')); cb.onClose && cb.onClose(false); }); return; }
    if (opt.ads === 'close') { later(60, () => { cb.onClose && cb.onClose(false); }); return; }
    if (opt.ads === 'silent') return;
    if (opt.ads === 'late') { later(1500, () => show(kind, cb)); return; }
    show(kind, cb);
  }
  function show(kind, cb) {
    emit('game_api_pause');
    cb.onOpen && cb.onOpen();
    plate(kind === 'rew' ? 'макет: видео за помощь' : 'макет: показ между раскладами', opt.adMs, () => {
      if (kind === 'rew' && opt.ads !== 'skip' && cb.onRewarded) cb.onRewarded();
      cb.onClose && cb.onClose(true);
      emit('game_api_resume');
    });
  }

  let playing = false;
  const bought = () => { try { const l = JSON.parse(rd('mock-buy') || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } };
  const payments = {
    getCatalog() { log.push('pay.catalog'); return Promise.resolve(opt.pay === 'none' ? [] : [{id: 'noAds', title: 'Без рекламы между раскладами', price: '49 YAN', priceValue: '49', priceCurrencyCode: 'YAN'}]); },
    getPurchases() { log.push('pay.purchases'); return Promise.resolve(bought().map(id => ({productID: id, purchaseToken: 'mock-' + id}))); },
    purchase(o) {
      log.push('pay.purchase');
      return new Promise((res, rej) => later(300, () => {
        if (opt.pay === 'fail') return rej(new Error('макет: окно оплаты закрыто'));
        const l = bought(); if (!l.includes(o.id)) l.push(o.id); wr('mock-buy', JSON.stringify(l));
        res({productID: o.id, purchaseToken: 'mock-' + o.id});
      }));
    },
  };
  const ysdk = {
    environment: {i18n: {lang: opt.lang, tld: 'ru'}},
    features: {
      LoadingAPI: {ready() { log.push('ready'); }},
      GameplayAPI: {
        start() { log.push('gp.start'); playing = true; },
        stop() { log.push('gp.stop'); playing = false; },
      },
    },
    adv: {
      showFullscreenAdv(o) { ad('full', o && o.callbacks); },
      showRewardedVideo(o) { ad('rew', o && o.callbacks); },
    },
    on(name, fn) { (handlers[name] = handlers[name] || []).push(fn); },
    off(name, fn) { handlers[name] = (handlers[name] || []).filter(f => f !== fn); },
    isAvailableMethod(name) { log.push('avail:' + name); return Promise.resolve(name.indexOf('leaderboards.') === 0); },
    leaderboards: {
      setScore(name, score) { log.push('lb.set:' + name + ':' + score); try { localStorage.setItem('mock-lb', JSON.stringify({name, score, rank: 4})); } catch (e) {} return Promise.resolve(); },
      getPlayerEntry(name) { log.push('lb.get:' + name); try { const q = JSON.parse(localStorage.getItem('mock-lb') || 'null'); if (q && q.name === name) return Promise.resolve({score: q.score, rank: q.rank}); } catch (e) {} return Promise.reject(Object.assign(new Error('нет записи'), {code: 'LEADERBOARD_PLAYER_NOT_PRESENT'})); },
    },
    getLeaderboards() { log.push('getLeaderboards'); return Promise.resolve({setLeaderboardScore(name, score) { return ysdk.leaderboards.setScore(name, score); }, getLeaderboardPlayerEntry(name) { return ysdk.leaderboards.getPlayerEntry(name); }}); },
    getPayments() { log.push('getPayments'); return Promise.resolve(payments); },
    getPlayer(o) {
      log.push('getPlayer' + (o && o.scopes === false ? ':noscopes' : ''));
      const player = {
        getUniqueID: () => 'mock-player',
        getData() {
          log.push('getData');
          if (__mock.hang > 0) { __mock.hang--; return new Promise(() => {}); }     /* чтение облака зависло */
          return new Promise((res, rej) => {
            if (opt.cloud === 'fail') { later(80, () => rej(new Error('макет: облако недоступно'))); return; }
            let d = {};
            try { d = JSON.parse(rd('mock-cloud') || '{}') || {}; } catch (e) {}
            later(opt.cloud === 'slow' ? 6000 : 80, () => res(d));
          });
        },
        setData(data, flush) {
          log.push('setData' + (flush ? ':flush' : ''));
          __mock.writes.push(Date.now());
          return new Promise((res, rej) => {
            if (opt.cloud === 'fail') { later(80, () => rej(new Error('макет: облако недоступно'))); return; }
            wr('mock-cloud', JSON.stringify(data));
            later(40, res);
          });
        },
      };
      return opt.cloud === 'fail' ? Promise.reject(new Error('макет: игрок недоступен')) : Promise.resolve(player);
    },
  };

  const __mock = window.__mock = {
    log, opt, writes: [], ads: [], hang: 0,
    get playing() { return playing; },
    pause(v) { emit(v ? 'game_api_pause' : 'game_api_resume'); },
    /* настройка на следующий запуск: __mock.set({ads:'close'}) и перезагрузка */
    set(o) { wr('mock-sdk', JSON.stringify(Object.assign({}, cfg, o))); },
    reset() { try { ls.removeItem('mock-sdk'); ls.removeItem('mock-cloud'); ls.removeItem('mock-buy'); } catch (e) {} },
    cloud(v) { if (v === undefined) { try { return JSON.parse(rd('mock-cloud') || 'null'); } catch (e) { return null; } } wr('mock-cloud', JSON.stringify(v)); },
  };

  window.YaGames = {
    init() {
      log.push('init');
      if (opt.init === 'hang') return new Promise(() => {});
      if (opt.init === 'fail') return Promise.reject(new Error('макет: SDK не запустился'));
      return new Promise(res => later(opt.init === 'late' ? 6000 : 50, () => res(ysdk)));
    },
  };
})();
