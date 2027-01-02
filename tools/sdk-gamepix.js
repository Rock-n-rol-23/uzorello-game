(function (root) {
  'use strict';
  function make(gpx, opt) {
    opt = opt || {};
    var num = function (v, d) { return v === undefined ? d : v; };
    var WAIT = num(opt.wait, 60000), TAIL = num(opt.tail, 5000);
    var win = opt.win || root, doc = opt.doc || root.document;
    var quiet = function (fn) { try { return fn(); } catch (e) {} };
    var listen = function (t, name, fn, o) { if (t && t.addEventListener) t.addEventListener(name, fn, o); };

    var handlers = {};
    var emit = function (name) { (handlers[name] || []).slice().forEach(function (fn) { quiet(fn); }); };
    var mute = function (on) { quiet(function () { win.dispatchEvent(new root.CustomEvent('uzorello:mute', {detail: {on: on}})); }); };

    var ready = false, paused = false, held = false, silent = false, show = null;
    function sync() {
      var next = ready && paused && !show;
      if (next === held) return;
      held = next;
      mute(held || silent);
      emit(held ? 'game_api_pause' : 'game_api_resume');
    }

    var own = function (n) {
      if (!n || n === doc || n === doc.body || n === doc.documentElement) return true;
      return ['stage', 'scr'].some(function (id) { var el = doc.getElementById(id); return !!el && el.contains(n); });
    };
    ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'keydown', 'keyup'].forEach(function (name) {
      listen(win, name, function (e) {
        if (!held || !own(e.target)) return;
        e.stopImmediatePropagation();
        if (e.cancelable) e.preventDefault();
      }, {capture: true, passive: false});
    });
    listen(doc, 'visibilitychange', function () { if (!doc.hidden) root.setTimeout(function () { mute(held || silent); }, 0); });

    function onPause() {
      paused = true;
      if (show) show.open(); else sync();
    }
    function onResume() {
      paused = false;
      if (show) show.tail(); else sync();
    }

    var progress = -1;
    function loading(pct) {
      if (pct <= progress) return;
      progress = pct;
      quiet(function () { gpx.lifecycle.loading(pct); });
    }

    var loaded = false, want = false, started = false;
    function begin() {
      if (!loaded || !want || started) return;
      started = true;
      quiet(function () { gpx.lifecycle.gameStart(); });
    }
    function finishLoading() {
      if (ready) return;
      ready = true;
      loading(100);
      sync();
      var p;
      try { p = Promise.resolve(gpx.lifecycle.loaded()); } catch (e) { return; }
      p.then(function () { loaded = true; begin(); }, function () {});
    }

    function ad(kind, cb) {
      cb = cb || {};
      var run = function (name, arg) { quiet(function () { if (typeof cb[name] === 'function') cb[name](arg); }); };
      var refuse = function (text) { run('onError', new Error('gamepix: ' + text)); run('onClose', false); };
      if (show || paused || !loaded || !gpx || !gpx.ads || typeof gpx.ads[kind] !== 'function') {
        root.setTimeout(function () { refuse('ad unavailable'); }, 0);
        return;
      }
      var opened = false, over = false, waitT = 0, tailT = 0;
      var end = function (ok, text) {
        if (over) return;
        over = true;
        root.clearTimeout(waitT); root.clearTimeout(tailT);
        show = null;
        sync();
        if (ok && !opened) run('onOpen');
        if (ok && kind === 'reward') run('onRewarded');
        if (ok || opened) run('onClose', ok || kind === 'interstitial');
        else refuse(text || 'no ad');
      };
      show = {
        open: function () {
          root.clearTimeout(waitT); root.clearTimeout(tailT);
          if (opened) return;
          opened = true;
          run('onOpen');
        },
        tail: function () {
          root.clearTimeout(tailT);
          if (opened) tailT = root.setTimeout(function () { end(false); }, TAIL);
        }
      };
      waitT = root.setTimeout(function () { end(false, 'ad timed out'); }, WAIT);
      var p;
      try { p = Promise.resolve(gpx.ads[kind]()); } catch (e) { p = Promise.reject(e); }
      p.then(function (r) { end(!!r && r.success === true, r && r.message); }, function () { end(false, 'ad failed'); });
    }

    var player = {getData: function () { return Promise.resolve(null); }, setData: function () { return Promise.resolve(); }};
    var sdk = {
      environment: {i18n: {lang: 'en', tld: 'com'}},
      uzorello: {wait: {full: WAIT + 1000, rew: WAIT + 1000}},
      features: {
        LoadingAPI: {ready: finishLoading},
        GameplayAPI: {start: function () { want = true; begin(); }, stop: function () { want = false; }}
      },
      adv: {
        showFullscreenAdv: function (o) { ad('interstitial', o && o.callbacks); },
        showRewardedVideo: function (o) { ad('reward', o && o.callbacks); }
      },
      on: function (name, fn) { (handlers[name] = handlers[name] || []).push(fn); },
      off: function (name, fn) { handlers[name] = (handlers[name] || []).filter(function (f) { return f !== fn; }); },
      getPlayer: function () { return Promise.resolve(player); }
    };
    if (!gpx) sdk.uzorello.ads = false;
    /* SDK v3 зовёт GamePix.on.<имя>, а если там не функция — GamePix.<имя>; без них пишет «has not been declared».
       Подписка events.on срабатывает вместе с ними, поэтому здесь её нет: один сигнал — один вызов */
    var declared = {
      pause: onPause,
      resume: onResume,
      soundOff: function () { silent = true; mute(true); },
      soundOn: function () { silent = false; mute(held); }
    };
    Object.keys(declared).forEach(function (name) {
      quiet(function () { if (!gpx.on || typeof gpx.on !== 'object') gpx.on = {}; gpx.on[name] = declared[name]; });
      quiet(function () { gpx[name] = declared[name]; });
    });
    loading(10);

    return {
      init: function () {
        loading(60);
        sdk.environment.i18n.lang = String(quiet(function () { return gpx.lang(); }) || 'en');
        return Promise.resolve(sdk);
      }
    };
  }
  if (root.__shimTest) { root.__gamepixShim = make; return; }
  root.YaGames = make(root.GamePix);
})(typeof window !== 'undefined' ? window : globalThis);
