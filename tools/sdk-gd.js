(function (root) {
  'use strict';
  var TAG = 'gamedistribution-jssdk';
  var LIVE = ['STARTED', 'IMPRESSION', 'FIRST_QUARTILE', 'MIDPOINT', 'THIRD_QUARTILE', 'COMPLETE', 'SKIPPED', 'USER_CLOSE', 'SDK_REWARDED_WATCH_COMPLETE'];
  function make(get, opt) {
    opt = opt || {};
    var num = function (v, d) { return v === undefined ? d : v; };
    var INIT = num(opt.init, 20000), ERR = num(opt.err, 3000), WAIT = num(opt.wait, 60000), GRACE = num(opt.grace, 300);
    var ASK_FULL = num(opt.askFull, 20000), ASK_REW = num(opt.askRew, 30000);
    var TAIL = num(opt.tail, 800), HANG = num(opt.hang, 5000), LIMIT = num(opt.limit, 175000), TOUCH = num(opt.touch, 3000);
    var TAP = num(opt.tap, 1500), PRE = num(opt.pre, 12000);
    var later = function (fn, ms) { return root.setTimeout(fn, ms); }, stop = function (t) { if (t) root.clearTimeout(t); };
    var call = function (fn, v) { if (typeof fn === 'function') try { fn(v); } catch (e) {} };
    var handlers = {}, held = false, seen = false, heldAt = 0, limit = 0, muted = false;
    var emit = function (name) { (handlers[name] || []).slice().forEach(function (fn) { call(fn); }); };
    var mute = function (on) { muted = on; call(opt.mute, on); };
    function hold() {
      seen = true;
      if (held) return;
      held = true; heldAt = Date.now();
      limit = later(function () { release(); if (show && show.opened) finish(show); }, LIMIT);
      if (!(handlers.game_api_pause || []).length) mute(true);
      emit('game_api_pause');
    }
    function release() {
      if (!held) return;
      held = false; stop(limit);
      if (muted) mute(false);
      emit('game_api_resume');
    }
    var show = null;
    function preload() {
      try {
        var g = get();
        if (g && typeof g.preloadAd === 'function') { var p = g.preloadAd('rewarded'); if (p && typeof p.then === 'function') p.then(null, function () {}); }
      } catch (e) {}
    }
    function end(s) {
      if (s.over) return false;
      s.over = true; s.timers.forEach(stop); if (show === s) show = null;
      if (s.pre) release();
      if (s.rewarded) later(preload, 0);
      return true;
    }
    function fail(s, text, unopened) {
      if (!end(s)) return;
      var e = new Error('gd: ' + text);
      if (unopened) e.unopened = true;
      call(s.cb.onError, e); call(s.cb.onClose, false);
    }
    function finish(s) {
      if (s.over) return;
      if (s.err && !s.live) { fail(s, 'показ сорвался', true); return; }
      end(s);
      call(s.cb.onClose, s.rewarded ? s.got : true);
    }
    function open(s) { if (s.opened) return; s.opened = true; stop(s.wait); call(s.cb.onOpen); }
    var plan = function (s, fn, ms) { var t = later(function () { if (!s.over) fn(); }, ms); s.timers.push(t); return t; };
    function settled(s, text) {
      if (s.over || s.settled) return;
      s.settled = true;
      plan(s, function () {
        if (!s.opened) fail(s, text || 'рекламы нет');
        else if (!held) finish(s);
        else plan(s, function () { release(); finish(s); }, HANG);
      }, GRACE);
    }
    function ad(type, cb, pre) {
      var s = {cb: cb || {}, rewarded: type === 'rewarded', pre: !!pre, opened: false, live: false, err: false, got: false, settled: false, over: false, timers: [], wait: 0};
      var refuse = function (text) { later(function () { fail(s, text); }, 0); };
      if (show || held) { refuse('другая реклама ещё не закончилась'); return; }
      var g = null;
      try { g = get(); } catch (e) {}
      if (!g || typeof g.showAd !== 'function') { refuse('SDK недоступен'); return; }
      show = s;
      preroll = true;
      s.wait = plan(s, function () { fail(s, 'площадка молчит'); }, pre ? PRE : WAIT);
      var p;
      try { p = Promise.resolve(g.showAd(type)); } catch (e) { p = Promise.reject(e); }
      p.then(function () { settled(s); }, function (e) { settled(s, String((e && e.message) || e || 'отказ')); });
    }
    var preroll = false, tapAt = -Infinity;
    function first() {
      if (preroll || opt.preroll === false) return;
      preroll = true;
      if (seen || Date.now() - tapAt > TAP) return;
      ad('interstitial', {}, true);
      if (show && show.pre) hold();
    }
    var state = '', wake = null, grace = 0;
    var answer = function (v) { if (state) return; state = v; if (wake) wake(); };
    function onEvent(e) {
      var name = e && e.name, s = show;
      if (s && LIVE.indexOf(name) >= 0) s.live = true;
      if (name === 'SDK_READY') { if (!state) later(preload, 0); answer('ready'); }
      else if (name === 'SDK_GAME_PAUSE') { hold(); if (s) open(s); }
      else if (name === 'SDK_GAME_START') {
        release();
        if (!s || !s.opened) return;
        if (!s.rewarded || s.got) finish(s);
        else plan(s, function () { finish(s); }, TAIL);
      } else if (name === 'SDK_REWARDED_WATCH_COMPLETE') {
        if (!s || !s.rewarded || s.got) return;
        open(s); s.got = true; call(s.cb.onRewarded);
        if (!held) plan(s, function () { finish(s); }, TAIL);
      } else if (name === 'AD_ERROR') { if (s) s.err = true; }
      else if (name === 'SDK_ERROR') {
        if (!state) { if (!grace) grace = later(function () { answer('error'); }, ERR); return; }
        if (s && s.opened && !s.live) plan(s, function () { if (!s.live) { s.err = true; release(); finish(s); } }, HANG);
      }
    }
    var player = {
      getData: function () { return Promise.resolve(null); },
      setData: function () { return Promise.resolve(); }
    };
    var sdk = {
      environment: {i18n: {lang: String(opt.lang || 'en'), tld: 'com'}},
      uzorello: {adGap: 0, wait: {full: ASK_FULL, rew: ASK_REW}},
      features: {LoadingAPI: {ready: function () {}}, GameplayAPI: {start: first, stop: function () {}}},
      adv: {
        showFullscreenAdv: function (o) { ad('interstitial', o && o.callbacks); },
        showRewardedVideo: function (o) { ad('rewarded', o && o.callbacks); }
      },
      on: function (name, fn) {
        (handlers[name] = handlers[name] || []).push(fn);
        if (name === 'game_api_pause' && held) later(function () { if (held && handlers[name].indexOf(fn) >= 0) call(fn); }, 0);
      },
      off: function (name, fn) { handlers[name] = (handlers[name] || []).filter(function (f) { return f !== fn; }); },
      getPlayer: function () { return Promise.resolve(player); }
    };
    var started = null;
    return {
      limits: {tap: TAP, pre: PRE, wait: WAIT, limit: LIMIT, touch: TOUCH},
      onEvent: onEvent,
      blocked: function () { answer('blocked'); },
      tap: function () { tapAt = Date.now(); },
      touch: function () {
        if (held && (!show || (show.pre && show.opened)) && Date.now() - heldAt >= TOUCH) { release(); if (show && show.opened) finish(show); }
      },
      init: function () {
        if (started) return started;
        started = new Promise(function (res, rej) {
          var t = later(function () { answer('timeout'); }, INIT);
          wake = function () { stop(t); stop(grace); if (state === 'ready') res(sdk); else rej(new Error('gd: SDK не запустился (' + state + ')')); };
          if (state) wake();
        });
        return started;
      }
    };
  }
  if (root.__shimTest) root.__gdShim = make;
  if (root.GD_OPTIONS && root.document) {
    var lang = 'en';
    try { lang = root.navigator.language || lang; } catch (e) {}
    var shim = make(function () { return root.gdsdk; }, {
      lang: lang,
      mute: function (on) { root.dispatchEvent(new root.CustomEvent('uzorello:mute', {detail: {on: on}})); }
    });
    root.GD_OPTIONS.onEvent = shim.onEvent;
    root.addEventListener('error', function (e) { if (e && e.target && e.target.id === TAG) shim.blocked(); }, true);
    root.document.addEventListener('keydown', function () { shim.tap(); }, true);
    root.document.addEventListener('pointerdown', function (e) {
      shim.tap();
      var stage = root.document.getElementById('stage');
      if (stage && e.target && stage.contains(e.target)) shim.touch();
    }, true);
    root.YaGames = {init: shim.init};
  }
})(typeof window !== 'undefined' ? window : globalThis);
