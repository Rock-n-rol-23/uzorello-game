/* Переходник для GameMonetize: поверх их SDK (window.sdk) отдаёт игре тот же набор вызовов, что SDK Яндекс Игр (window.YaGames).
   Сверено 02.01.2027 с https://gamemonetize.com/guides/gamemonetize-sdk-reference,
   https://gamemonetize.com/guides/html5-game-requirements-checklist и кодом https://api.gamemonetize.com/sdk.js:
   - showBanner() ничего не возвращает: показ — это SDK_GAME_PAUSE, конец показа или отказ — SDK_GAME_START (бывает и без паузы перед ним);
   - showRewarded() проверяет, что вызван из нажатия игрока, и всегда завершается объектом {rewarded, reason}; награда только по rewarded === true,
     события SDK_REWARDED_GRANTED и SDK_REWARDED_SKIPPED дублируют этот ответ и здесь не учитываются;
   - сразу за роликом реклама между забегами не запрашивается: после открытого ролика переходник минуту отвечает на неё отказом;
   - rewardedReady() говорит, можно ли сейчас предложить ролик: от него зависит событие uzorello:ads, по которому игра прячет кнопки за ролик;
   - sdk.js сам вызывает showBanner() через 1,5 секунды после первого нажатия, если игра его ещё не вызывала; это отключает
     autoAd:false в SDK_OPTIONS (tools/build-gamemonetize.mjs), в справочнике параметра нет. */
(function (root) {
  'use strict';
  var TAG = 'gamemonetize-sdk';
  function make(get, opt) {
    opt = opt || {};
    var num = function (v, d) { return v === undefined ? d : v; };
    var SILENT = num(opt.silent, 8000), WAIT = num(opt.wait, 60000);
    var ASK_FULL = num(opt.askFull, 9000), ASK_REW = num(opt.askRew, 30000);
    var TAIL = num(opt.tail, 2000), HANG = num(opt.hang, 5000), LIMIT = num(opt.limit, 175000), TOUCH = num(opt.touch, 3000), POLL = num(opt.poll, 1000), AFTER = num(opt.after, 60000);
    var later = function (fn, ms) { return root.setTimeout(fn, ms); }, stop = function (t) { if (t) root.clearTimeout(t); };
    var call = function (fn, v) { if (typeof fn === 'function') try { fn(v); } catch (e) {} };
    var api = function () { try { return get() || null; } catch (e) { return null; } };

    var handlers = {}, held = false, heldAt = 0, limit = 0, muted = false;
    var emit = function (name) { (handlers[name] || []).slice().forEach(function (fn) { call(fn); }); };
    var mute = function (on) { muted = on; call(opt.mute, on); };
    function hold() {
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

    var live = false, offered = false;
    function offer(on) {
      if (on === offered) return;
      offered = on;
      sdk.uzorello.ads = on;
      call(opt.ads, on);
    }
    function check() {
      if (show || held) return;
      var g = api(), on = false;
      try { on = live && !!g && typeof g.showRewarded === 'function' && g.rewardedReady() === true; } catch (e) {}
      offer(on);
    }

    var show = null, rewardedAt = -Infinity;
    function end(s) {
      if (s.over) return false;
      s.over = true; s.timers.forEach(stop); if (show === s) show = null;
      later(check, 0);
      return true;
    }
    function fail(s, text) {
      if (!end(s)) return;
      call(s.cb.onError, new Error('gamemonetize: ' + text)); call(s.cb.onClose, false);
    }
    function finish(s) {
      if (!end(s)) return;
      call(s.cb.onClose, s.rewarded ? s.got : true);
      if (held) later(function () { if (!show) release(); }, HANG);
    }
    function open(s) { if (s.opened) return; s.opened = true; stop(s.wait); if (s.rewarded) rewardedAt = Date.now(); call(s.cb.onOpen); }
    var plan = function (s, fn, ms) { var t = later(function () { if (!s.over) fn(); }, ms); s.timers.push(t); return t; };
    function answer(s, r) {
      if (s.over) return;
      if (r && r.rewarded === true) { open(s); s.got = true; call(s.cb.onRewarded); finish(s); return; }
      if (s.opened) finish(s); else fail(s, String((r && r.reason) || 'no_ad'));
    }
    function ad(rewarded, cb) {
      var s = {cb: cb || {}, rewarded: rewarded, opened: false, got: false, over: false, timers: [], wait: 0};
      var refuse = function (text) { later(function () { fail(s, text); }, 0); };
      if (show || held) { refuse('busy'); return; }
      if (!rewarded && Date.now() - rewardedAt < AFTER) { refuse('after_rewarded'); return; }
      var g = api(), name = rewarded ? 'showRewarded' : 'showBanner';
      if (!live || !g || typeof g[name] !== 'function') { refuse('not_ready'); return; }
      show = s;
      s.wait = plan(s, function () { fail(s, 'timeout'); }, rewarded ? WAIT : SILENT);
      try {
        var p = g[name]();
        if (rewarded) Promise.resolve(p).then(function (r) { answer(s, r); }, function () { answer(s, null); });
      } catch (e) { fail(s, 'error'); }
    }

    function onEvent(e) {
      var name = e && e.name, s = show;
      if (name === 'SDK_READY') { live = true; later(check, 0); }
      else if (name === 'SDK_GAME_PAUSE') { hold(); if (s) open(s); }
      else if (name === 'SDK_GAME_START') {
        release();
        if (!s) { later(check, 0); return; }
        if (!s.rewarded) { if (s.opened) finish(s); else fail(s, 'no_ad'); }
        else if (s.opened) plan(s, function () { finish(s); }, TAIL);
      } else if (name === 'SDK_ERROR') {
        live = false;
        release();
        if (s) fail(s, 'error');
        offer(false);
      }
    }

    var player = {
      getData: function () { return Promise.resolve(null); },
      setData: function () { return Promise.resolve(); }
    };
    var sdk = {
      environment: {i18n: {lang: 'en', tld: 'com'}},
      uzorello: {ads: false, wait: {full: ASK_FULL, rew: ASK_REW}},
      features: {LoadingAPI: {ready: function () {}}, GameplayAPI: {start: function () {}, stop: function () {}}},
      adv: {
        showFullscreenAdv: function (o) { ad(false, o && o.callbacks); },
        showRewardedVideo: function (o) { ad(true, o && o.callbacks); }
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
      limits: {silent: SILENT, wait: WAIT, limit: LIMIT, touch: TOUCH},
      onEvent: onEvent,
      check: check,
      blocked: function () { live = false; offer(false); },
      touch: function () {
        if (held && !show && Date.now() - heldAt >= TOUCH) release();
      },
      init: function () {
        if (!started) {
          started = Promise.resolve(sdk);
          if (POLL > 0 && typeof root.setInterval === 'function') root.setInterval(check, POLL);
        }
        return started;
      }
    };
  }
  if (root.__shimTest) root.__gamemonetizeShim = make;
  if (root.SDK_OPTIONS && root.document) {
    var shim = make(function () { return root.sdk; }, {
      mute: function (on) { root.dispatchEvent(new root.CustomEvent('uzorello:mute', {detail: {on: on}})); },
      ads: function (on) { root.dispatchEvent(new root.CustomEvent('uzorello:ads', {detail: {on: on}})); }
    });
    root.SDK_OPTIONS.onEvent = shim.onEvent;
    root.addEventListener('error', function (e) { if (e && e.target && e.target.id === TAG) shim.blocked(); }, true);
    root.document.addEventListener('pointerdown', function (e) {
      try { if (!root.document.hasFocus()) root.focus(); } catch (x) {}
      shim.check();
      var stage = root.document.getElementById('stage');
      if (stage && e.target && stage.contains(e.target)) shim.touch();
    }, true);
    root.YaGames = {init: shim.init};
  }
})(typeof window !== 'undefined' ? window : globalThis);
