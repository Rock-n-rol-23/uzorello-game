(function () {
  'use strict';
  const ls = (() => { try { return window.localStorage; } catch (e) { return null; } })();
  let cfg = {};
  try { cfg = JSON.parse(ls.getItem('mock-poki') || '{}') || {}; } catch (e) {}
  const opt = Object.assign({init: 'ok', ads: 'ok', lang: 'en'}, cfg);
  const log = [], bad = [];
  const later = (ms, fn) => setTimeout(fn, ms);
  let last = '', inAd = false, input = false, playing = false;
  for (const n of ['pointerdown', 'keydown']) window.addEventListener(n, () => { input = true; }, true);
  const wrong = text => { bad.push(text); console.error('mock poki: ' + text); };
  const event = name => {
    if (inAd) wrong(name + ' during break');
    if (last === name) wrong(name + ' twice');
    if (name === 'gameplayStart' && !input) wrong('gameplayStart before input');
    log.push(name); last = name;
    if (name !== 'gameLoadingFinished') playing = name === 'gameplayStart';
  };

  function plate(text, ms) {
    return new Promise(res => {
      const el = document.createElement('div');
      el.id = 'mock-ad';
      el.textContent = text;
      el.style.cssText = 'position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:rgba(0,0,0,.86);color:#fff;font:600 20px system-ui,sans-serif';
      document.body.appendChild(el);
      if (ms) later(ms, () => { el.remove(); res(); });
    });
  }
  function ad(kind, onStart) {
    log.push(kind);
    if (playing) wrong(kind + ' without gameplayStop');
    const show = async () => {
      inAd = true;
      if (typeof onStart === 'function') onStart();
      await plate(kind === 'rewardedBreak' ? 'mock Poki: rewarded' : 'mock Poki: commercial', opt.ads === 'stuck' ? 0 : 1200);
      inAd = false;
      return kind === 'rewardedBreak' ? opt.ads !== 'closed' : undefined;
    };
    if (opt.ads === 'hang') return new Promise(() => {});
    if (opt.ads === 'fail') return new Promise((res, rej) => later(60, () => rej(new Error('mock: break failed'))));
    if (opt.ads === 'none') return new Promise(res => later(60, () => res(kind === 'rewardedBreak' ? false : undefined)));
    return new Promise(res => later(opt.ads === 'late' ? 15000 : 60, () => res(show())));
  }

  window.PokiSDK = {
    init() {
      log.push('init');
      if (opt.init === 'hang') return new Promise(() => {});
      return new Promise((res, rej) => later(50, () => opt.init === 'fail' ? rej(new Error('mock: SDK failed')) : res()));
    },
    gameLoadingFinished() { event('gameLoadingFinished'); },
    gameplayStart() { event('gameplayStart'); },
    gameplayStop() { event('gameplayStop'); },
    commercialBreak(onStart) { return ad('commercialBreak', onStart); },
    rewardedBreak(onStart) { return ad('rewardedBreak', onStart); },
    getLanguage() { return opt.lang; },
    measure(category, what, action) {
      if (inAd) wrong('measure during break');
      log.push('measure:' + [category, what, action].join('/'));
    }
  };
  window.__mock = {
    log, bad, opt,
    get playing() { return playing; },
    set(o) { try { ls.setItem('mock-poki', JSON.stringify(Object.assign({}, cfg, o))); } catch (e) {} },
    reset() { try { ls.removeItem('mock-poki'); } catch (e) {} }
  };
})();
