(function (root) {
  'use strict';
  function make(opt) {
    opt = Object.assign({ads: 'ok', lang: 'en', loaded: 'ok', time: 1200}, opt);
    const log = [], bad = [], subs = {pause: [], resume: [], soundOn: [], soundOff: []};
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const wrong = text => { bad.push(text); console.error('mock gamepix: ' + text); };
    let last = -1, loaded = false, begun = false, inAd = false;
    /* как в SDK v3: сначала GamePix.on.<имя>, затем GamePix.<имя>; подписчики events.on получают сигнал следом */
    const emit = name => {
      log.push(name);
      const fn = typeof sdk.on[name] === 'function' ? sdk.on[name] : typeof sdk[name] === 'function' ? sdk[name] : null;
      if (fn) fn(); else wrong('GamePix.' + name + ' has not been declared');
      subs[name].slice().forEach(f => f(null));
    };
    function plate(text) {
      if (!root.document || !root.document.body) return {remove() {}};
      const el = root.document.createElement('div');
      el.id = 'mock-ad';
      el.textContent = text;
      el.style.cssText = 'position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:rgba(0,0,0,.86);color:#fff;font:600 20px system-ui,sans-serif';
      root.document.body.appendChild(el);
      return el;
    }
    async function ad(kind) {
      log.push(kind);
      if (!loaded) wrong(kind + ' before loaded');
      if (inAd) wrong(kind + ' during ad');
      if (opt.ads === 'hang') return new Promise(() => {});
      await wait(20);
      if (opt.ads === 'reject') throw new Error('mock: ad rejected');
      if (opt.ads === 'nofill') return {success: false, message: 'No ad available'};
      inAd = true;
      emit('pause');
      const el = plate('mock GamePix: ' + kind);
      await wait(opt.time);
      el.remove();
      inAd = false;
      emit('resume');
      return {success: opt.ads !== 'cancel'};
    }
    const sdk = {
      lifecycle: {
        loading(pct) {
          if (loaded || !Number.isInteger(pct) || pct < 0 || pct > 100 || pct <= last) wrong('loading ' + pct);
          last = pct; log.push('loading:' + pct);
        },
        loaded() {
          if (loaded) wrong('loaded twice');
          log.push('loaded');
          if (opt.loaded === 'hang') return new Promise(() => {});
          return wait(20).then(() => { loaded = true; return {}; });
        },
        gameStart() {
          if (!loaded) wrong('gameStart before loaded');
          if (begun) wrong('gameStart twice');
          const first = !begun;
          begun = true; log.push('gameStart');
          return first;
        }
      },
      events: {on(name, fn) { subs[name].push(fn); return () => { subs[name] = subs[name].filter(f => f !== fn); }; }},
      ads: {interstitial: () => ad('interstitial'), reward: () => ad('reward')},
      lang: () => opt.lang,
      on: {pause: false, resume: false, soundOn: false, soundOff: false},
      pause: false, resume: false, soundOn: false, soundOff: false
    };
    return {log, bad, opt, emit, sdk};
  }
  if (root.__shimTest) { root.__gamepixMock = make; return; }
  let cfg = {};
  try { cfg = JSON.parse(root.localStorage.getItem('mock-gamepix') || '{}') || {}; } catch (e) {}
  const mock = make(cfg);
  root.GamePix = mock.sdk;
  root.__mock = mock;
})(typeof window !== 'undefined' ? window : globalThis);
