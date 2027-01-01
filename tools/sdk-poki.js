(function (root) {
  'use strict';
  function make(poki, opt) {
    opt = opt || {};
    var num = function (v, d) { return v === undefined ? d : v; };
    var INIT = num(opt.init, 20000), SOFT_FULL = num(opt.softFull, 20000), SOFT_REW = num(opt.softRew, 30000);
    var HARD = num(opt.hard, 60000), LIMIT = num(opt.limit, 180000), FLIP = num(opt.flip, 60);
    var win = opt.win || root, doc = opt.doc || root.document;
    var listen = function (t, name, fn, o) { try { if (t && t.addEventListener) t.addEventListener(name, fn, o); } catch (e) {} };
    var call = function (name, args) { try { if (typeof poki[name] === 'function') return poki[name].apply(poki, args || []); } catch (e) {} };

    var handlers = {};
    var emit = function (name) { (handlers[name] || []).slice().forEach(function (fn) { try { fn(); } catch (e) {} }); };
    var muted = false;
    function mute(on) {
      if (muted === on) return;
      muted = on;
      try { win.dispatchEvent(new root.CustomEvent('uzorello:mute', {detail: {on: on}})); } catch (e) {}
    }

    var up = 0, gate = false;
    var want = false, sent = false, touched = false, stopAt = -Infinity, flip = 0;
    function sync() {
      root.clearTimeout(flip);
      if (up !== 1 || gate || want === sent) return;
      if (!want) { sent = false; stopAt = Date.now(); call('gameplayStop'); return; }
      if (!touched) return;
      var left = stopAt + FLIP - Date.now();
      if (left > 0) { flip = root.setTimeout(sync, left); return; }
      sent = true; call('gameplayStart');
    }
    function touch() { if (!touched) { touched = true; sync(); } }
    listen(doc, 'pointerdown', touch, true);
    listen(doc, 'keydown', touch, true);

    var current = null;
    function ad(method, soft, cb) {
      cb = cb || {};
      var run = function (name, arg) { try { if (typeof cb[name] === 'function') cb[name](arg); } catch (e) {} };
      var refuse = function (text) { run('onError', new Error(text)); run('onClose', false); };
      if (current || typeof poki[method] !== 'function') { root.setTimeout(function () { refuse('poki: break unavailable'); }, 0); return; }
      var me = current = {}, state = 0, gone = false, softT = 0, hardT = 0, limitT = 0;
      var free = function () {
        root.clearTimeout(softT); root.clearTimeout(hardT); root.clearTimeout(limitT);
        if (current === me) current = null;
      };
      var release = function () { if (current && current !== me) return; gate = false; mute(false); sync(); };
      var start = function () {
        if (state) return;
        state = 1;
        root.clearTimeout(softT); root.clearTimeout(hardT);
        if (sent) { sent = false; stopAt = Date.now(); call('gameplayStop'); }
        current = me; gate = true; mute(true);
        limitT = root.setTimeout(function () { finish(false); }, LIMIT);
        if (gone) emit('game_api_pause'); else run('onOpen');
      };
      var finish = function (ok, err) {
        if (state === 2) return;
        var opened = state === 1;
        state = 2; free();
        if (gone) { if (opened) { emit('game_api_resume'); release(); } return; }
        if (ok && method === 'rewardedBreak') run('onRewarded');
        if (opened) run('onClose', method === 'commercialBreak' || !!ok);
        else if (ok) run('onClose', true);
        else refuse(err || 'poki: no break');
        release();
      };
      if (sent) { sent = false; stopAt = Date.now(); call('gameplayStop'); }
      gate = true; mute(true);
      softT = root.setTimeout(release, soft);
      hardT = root.setTimeout(function () {
        if (state) return;
        gone = true; free();
        refuse('poki: break timed out');
      }, HARD);
      var p;
      try { p = Promise.resolve(poki[method](start)); } catch (e) { p = Promise.reject(e); }
      p.then(function (v) { finish(method === 'rewardedBreak' && v === true); }, function () { finish(false, 'poki: break failed'); });
    }

    function lang() {
      var l = call('getLanguage');
      if (!l) try { l = root.navigator.language; } catch (e) {}
      return String(l || 'en').toLowerCase();
    }
    var loaded = false;
    var player = {getData: function () { return Promise.resolve(null); }, setData: function () { return Promise.resolve(); }};
    var sdk = {
      environment: {i18n: {lang: 'en', tld: 'com'}},
      uzorello: {adGap: 0, wait: {full: SOFT_FULL, rew: SOFT_REW}},
      features: {
        LoadingAPI: {ready: function () { if (loaded) return; loaded = true; call('gameLoadingFinished'); }},
        GameplayAPI: {start: function () { want = true; sync(); }, stop: function () { want = false; sync(); }}
      },
      adv: {
        showFullscreenAdv: function (o) { ad('commercialBreak', SOFT_FULL, o && o.callbacks); },
        showRewardedVideo: function (o) { ad('rewardedBreak', SOFT_REW, o && o.callbacks); }
      },
      on: function (name, fn) { (handlers[name] = handlers[name] || []).push(fn); },
      off: function (name, fn) { handlers[name] = (handlers[name] || []).filter(function (f) { return f !== fn; }); },
      getPlayer: function () { return Promise.resolve(player); }
    };

    var broken = false, onBroken = null;
    listen(win, 'error', function (e) {
      var t = e && e.target, src = String((t && t.src) || '');
      if (up || !/^https:\/\/game-cdn\.poki\.com\/.*poki-sdk-/.test(src)) return;
      broken = true; if (onBroken) onBroken();
    }, true);
    listen(win, 'keydown', function (e) { if (['ArrowDown', 'ArrowUp', ' '].indexOf(e.key) >= 0) e.preventDefault(); });
    listen(win, 'wheel', function (e) { e.preventDefault(); }, {passive: false});

    var started = null;
    return {
      init: function () {
        if (started) return started;
        started = new Promise(function (res, rej) {
          var t = 0;
          var fail = function (e) { if (up) return; up = -1; root.clearTimeout(t); rej(e); };
          onBroken = function () { fail(new Error('poki: SDK failed to load')); };
          if (broken) { onBroken(); return; }
          t = root.setTimeout(function () { fail(new Error('poki: SDK timed out')); }, INIT);
          var p;
          try { p = Promise.resolve(poki.init()); } catch (e) { p = Promise.reject(e); }
          p.then(function () {
            if (up) return;
            up = 1; root.clearTimeout(t);
            sdk.environment.i18n.lang = lang();
            res(sdk); sync();
          }, fail);
        });
        return started;
      }
    };
  }
  if (root.__shimTest) root.__pokiShim = make;
  if (root.PokiSDK && typeof root.PokiSDK.init === 'function') root.YaGames = make(root.PokiSDK);
})(typeof window !== 'undefined' ? window : globalThis);
