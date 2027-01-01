(function () {
  'use strict';
  const ls = window.localStorage;
  const rd = k => { try { return ls.getItem(k); } catch (e) { return null; } };
  const wr = (k, v) => { try { ls.setItem(k, v); } catch (e) {} };
  let cfg = {};
  try { cfg = JSON.parse(rd('mock-cg') || '{}') || {}; } catch (e) {}
  const opt = Object.assign({init: 'ok', ads: 'ok', mute: 'off', data: 'ok', lang: 'en-US'}, cfg);
  const log = [], listeners = [], settings = {disableChat: false, muteAudio: opt.mute === 'on'};
  const later = (ms, fn) => setTimeout(fn, ms);
  const err = (code, message) => Object.assign(new Error('mock: ' + message), {code});
  let env = 'uninitialized', adBusy = false;

  function plate(text, ms, done) {
    const el = document.createElement('div');
    el.id = 'mock-ad';
    el.textContent = text;
    el.style.cssText = 'position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:rgba(0,0,0,.86);color:#fff;font:600 20px system-ui,sans-serif';
    document.body.appendChild(el);
    later(ms, () => { el.remove(); done(); });
  }
  const store = () => { try { return JSON.parse(rd('mock-cg-data') || '{}') || {}; } catch (e) { return {}; } };
  const data = fn => (...a) => {
    if (opt.data === 'off') throw err('dataModuleDisabled', 'data module off');
    if (opt.data === 'fail') throw err('other', 'data unavailable');
    return fn(...a);
  };
  const note = name => () => { log.push(name); };
  const modules = {
    ad: {
      async requestAd(type, cb) {
        log.push('ad.' + type);
        if (adBusy) { cb.adError(err('other', 'already requested')); return; }
        if (opt.ads === 'fail') { later(60, () => cb.adError(err('unfilled', 'no fill'))); return; }
        if (opt.ads === 'off') { later(60, () => cb.adError(err('adsDisabled', 'ads disabled'))); return; }
        adBusy = true;
        if (opt.ads === 'hang') return;
        later(opt.ads === 'late' ? 1500 : 60, () => {
          cb.adStarted();
          plate(type === 'rewarded' ? 'mock: rewarded' : 'mock: midgame', 1200, () => {
            adBusy = false;
            if (opt.ads === 'broken') cb.adError(err('other', 'broken')); else cb.adFinished();
          });
        });
      },
      hasAdblock: () => Promise.resolve(false)
    },
    game: {
      settings,
      gameplayStart: note('gameplayStart'), gameplayStop: note('gameplayStop'),
      loadingStart: note('loadingStart'), loadingStop: note('loadingStop'), happytime: note('happytime'),
      addSettingsChangeListener(fn) { listeners.push(fn); },
      removeSettingsChangeListener(fn) { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }
    },
    user: {systemInfo: {countryCode: 'US', locale: opt.lang, device: {type: 'desktop'}}},
    data: {
      getItem: data(k => { log.push('data.get'); const d = store(); return Object.prototype.hasOwnProperty.call(d, k) ? d[k] : null; }),
      setItem: data((k, v) => { log.push('data.set'); const d = store(); d[k] = String(v); wr('mock-cg-data', JSON.stringify(d)); }),
      removeItem: data(k => { const d = store(); delete d[k]; wr('mock-cg-data', JSON.stringify(d)); }),
      clear: data(() => wr('mock-cg-data', '{}'))
    }
  };
  const SDK = {
    get environment() { return env; },
    init() {
      log.push('init');
      if (opt.init === 'hang') return new Promise(() => {});
      return new Promise((res, rej) => later(50, () => {
        if (opt.init === 'fail') { rej(err('initFailed', 'init failed')); return; }
        env = opt.init === 'disabled' ? 'disabled' : 'local';
        res();
      }));
    }
  };
  for (const name of Object.keys(modules)) {
    Object.defineProperty(SDK, name, {get() { if (env !== 'local') throw err('sdkDisabled', 'SDK off: ' + env); return modules[name]; }});
  }

  window.__mock = {
    log, opt,
    mute(on) { settings.muteAudio = !!on; listeners.slice().forEach(fn => fn(settings)); },
    set(o) { wr('mock-cg', JSON.stringify(Object.assign({}, cfg, o))); },
    reset() { try { ls.removeItem('mock-cg'); ls.removeItem('mock-cg-data'); } catch (e) {} }
  };
  if (opt.init === 'blocked') window.__cgFail = true; else window.CrazyGames = {SDK};
})();
