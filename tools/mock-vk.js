/* Макет VK Bridge для проверки в браузере. В настоящую сборку не попадает:
   его кладёт рядом с игрой только `node tools/build-vk.mjs --dev`, вместо библиотеки VK.

   Настройки: localStorage['mock-vk'] = JSON
     init:  'ok' | 'hang' | 'fail'              ответ на VKWebAppInit
     ads:   'ok' | 'none' | 'fail' | 'closed' | 'silent'
            показ: идёт до конца / показывать нечего / показ сорвался / игрок закрыл раньше времени / площадка молчит
     store: 'ok' | 'fail' | 'slow'              хранилище: работает / ошибка / ответ через 6 с
     pay:   'ok' | 'fail'                       окно оплаты: покупка прошла / закрыто без покупки
     adMs:  1200                                сколько длится показ
   Хранилище лежит в localStorage['mock-vk-store']. Журнал вызовов: window.__mockVk.log.
   Свернуть и вернуть игру, как в приложении VK: __mockVk.hide(), __mockVk.restore(). */
(function () {
  const ls = window.localStorage;
  const rd = k => { try { return ls.getItem(k); } catch (e) { return null; } };
  const wr = (k, v) => { try { ls.setItem(k, v); } catch (e) {} };
  let cfg = {};
  try { cfg = JSON.parse(rd('mock-vk') || '{}') || {}; } catch (e) {}
  const opt = Object.assign({init: 'ok', ads: 'ok', store: 'ok', pay: 'ok', adMs: 1200}, cfg);
  const log = [], subs = [];
  const later = (ms, fn) => setTimeout(fn, ms);
  const after = (ms, v) => new Promise(res => later(ms, () => res(v)));
  const refuse = (ms, text) => new Promise((res, rej) => later(ms, () => rej({error_type: 'client_error', error_data: {error_code: 1, error_reason: text}})));
  const store = () => { try { return JSON.parse(rd('mock-vk-store') || '{}') || {}; } catch (e) { return {}; } };
  const emit = type => subs.slice().forEach(fn => { try { fn({detail: {type, data: {}}}); } catch (e) { console.error(e); } });

  function plate(text, ms) {
    return new Promise(res => {
      const el = document.createElement('div');
      el.id = 'mock-ad';
      el.textContent = text;
      el.style.cssText = 'position:fixed;inset:0;z-index:99999;display:grid;place-items:center;padding:16px;text-align:center;background:rgba(0,0,0,.86);color:#fff;font:600 20px system-ui,sans-serif';
      document.body.appendChild(el);
      later(ms, () => { el.remove(); res(); });
    });
  }

  const bridge = {
    subscribe(fn) { subs.push(fn); },
    unsubscribe(fn) { const i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); },
    send(name, p) {
      p = p || {};
      log.push(name + (p.ad_format ? ':' + p.ad_format : p.key ? ':' + p.key : ''));
      if (name === 'VKWebAppInit') return opt.init === 'hang' ? new Promise(() => {}) : opt.init === 'fail' ? refuse(50, 'макет: запуск') : after(50, {result: true});
      if (name === 'VKWebAppStorageGet') {
        if (opt.store === 'fail') return refuse(80, 'макет: хранилище');
        const s = store();
        return after(opt.store === 'slow' ? 6000 : 80, {keys: (p.keys || []).map(key => ({key, value: s[key] || ''}))});
      }
      if (name === 'VKWebAppStorageSet') {
        if (opt.store === 'fail') return refuse(80, 'макет: хранилище');
        if (String(p.value).length > 4096) return refuse(20, 'макет: значение длиннее 4096 знаков');
        const s = store(); s[p.key] = String(p.value); wr('mock-vk-store', JSON.stringify(s));
        __mockVk.writes.push(Date.now());
        return after(40, {result: true});
      }
      if (name === 'VKWebAppCheckNativeAds') return opt.ads === 'silent' ? new Promise(() => {}) : after(60, {result: opt.ads !== 'none'});
      if (name === 'VKWebAppShowNativeAds') {
        if (opt.ads === 'fail') return refuse(60, 'макет: показ сорвался');
        __mockVk.ads.push({kind: p.ad_format, at: Date.now()});
        if (opt.ads === 'closed') return plate('макет VK: видео закрыто раньше времени', 2500).then(() => ({result: false}));
        return plate(p.ad_format === 'reward' ? 'макет VK: видео за помощь' : 'макет VK: показ между раскладами', opt.adMs).then(() => ({result: true}));
      }
      if (name === 'VKWebAppShowOrderBox') return opt.pay === 'fail' ? refuse(300, 'макет: окно оплаты закрыто') : after(300, {success: true});
      return refuse(20, 'макет: неизвестный вызов ' + name);
    }
  };

  const __mockVk = window.__mockVk = {
    log, opt, writes: [], ads: [],
    hide() { emit('VKWebAppViewHide'); },
    restore() { emit('VKWebAppViewRestore'); },
    /* настройка на следующий запуск: __mockVk.set({ads:'none'}) и перезагрузка */
    set(o) { wr('mock-vk', JSON.stringify(Object.assign({}, cfg, o))); },
    reset() { try { ls.removeItem('mock-vk'); ls.removeItem('mock-vk-store'); } catch (e) {} },
    store
  };
  window.vkBridge = bridge;
})();
