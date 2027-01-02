/* В списке gp.platform.type нет кода Пикабу (https://docs.gamepush.com/docs/platforms/): площадка узнаётся по слову pikabu в type, tag или адресе страницы. */
(function (root) {
  'use strict';
  var FIELD = 'progress';
  var RUSSIAN = ['VK', 'OK', 'VK_PLAY', 'MOI_MIR', 'SMARTMARKET', 'FOTOSTRANA', 'BEELINE', 'RUSTORE'];
  function make(opt) {
    opt = opt || {};
    var num = function (v, d) { return v === undefined ? d : v; };
    var INIT = num(opt.init, 30000), READY = num(opt.ready, 10000), SYNC = num(opt.sync, 2000);
    var WAIT = num(opt.wait, 60000), LIMIT = num(opt.limit, 175000), HANG = num(opt.hang, 1000), AFTER = num(opt.after, 60000), TAIL = num(opt.tail, 3000);
    var ASK_FULL = num(opt.askFull, 20000), ASK_REW = num(opt.askRew, 30000), OK_GAP = num(opt.okGap, 180000);
    var win = opt.win || root, doc = opt.doc || root.document;
    var later = function (fn, ms) { return root.setTimeout(fn, ms); }, stop = function (t) { if (t) root.clearTimeout(t); };
    var quiet = function (fn) { try { return fn(); } catch (e) {} };
    var gp = null;

    var handlers = {}, held = false, sdkPaused = false, adOpen = false, adT = 0;
    var emit = function (name) { (handlers[name] || []).slice().forEach(function (fn) { quiet(fn); }); };
    function sync() {
      var next = sdkPaused || adOpen;
      if (next === held) return;
      held = next;
      emit(held ? 'game_api_pause' : 'game_api_resume');
    }
    var settleT = 0;
    function settle() {
      stop(settleT);
      settleT = later(function () {
        settleT = 0;
        reread();
        if (!sdkPaused || adOpen || (doc && doc.hidden)) return;
        if (gp && gp.isPaused === true) { settle(); return; }
        sdkPaused = false; sync();
      }, HANG);
      if (settleT && settleT.unref) settleT.unref();
    }

    var sound = {all: false, sfx: false, music: false};
    function reread() {
      var s = gp && gp.sounds, was = [sound.all, sound.sfx, sound.music].join();
      if (!s) return;
      if (typeof s.isMuted === 'boolean') sound.all = s.isMuted;
      if (typeof s.isSFXMuted === 'boolean') sound.sfx = s.isSFXMuted;
      if (typeof s.isMusicMuted === 'boolean') sound.music = s.isMusicMuted;
      if ([sound.all, sound.sfx, sound.music].join() !== was) mute();
    }
    function mute() {
      var detail = {on: sound.all || sound.sfx};
      quiet(function () { win.dispatchEvent(new root.CustomEvent('uzorello:mute', {detail: detail})); });
    }

    var own = function (n) {
      if (!doc || !n || n === doc || n === doc.body || n === doc.documentElement) return true;
      return ['stage', 'scr'].some(function (id) { var el = doc.getElementById(id); return !!el && el.contains(n); });
    };
    ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'keydown', 'keyup'].forEach(function (name) {
      if (!win.addEventListener) return;
      win.addEventListener(name, function (e) {
        if (!adOpen || !own(e.target)) return;
        e.stopImmediatePropagation();
        if (e.cancelable) e.preventDefault();
      }, {capture: true, passive: false});
    });

    var show = null, lastAd = -Infinity, typed = false;
    function adStart() {
      adOpen = true; lastAd = Date.now();
      stop(adT); adT = later(adClose, LIMIT);
      if (show) show.open();
      sync();
    }
    function adClose() {
      stop(adT); adT = 0;
      if (adOpen) lastAd = Date.now();
      adOpen = false; typed = false;
      if (show) show.tail();
      sync(); settle();
    }
    function ad(rewarded, cb) {
      cb = cb || {};
      var run = function (name, arg) { quiet(function () { if (typeof cb[name] === 'function') cb[name](arg); }); };
      var refuse = function (text) { run('onError', new Error('gamepush: ' + text)); run('onClose', false); };
      var no = function (text) { later(function () { refuse(text); }, 0); };
      var ads = gp && gp.ads, method = rewarded ? 'showRewardedVideo' : 'showFullscreen';
      if (show || adOpen || !ads || typeof ads[method] !== 'function') { no('ad unavailable'); return; }
      if (!(rewarded ? ads.isRewardedAvailable : ads.isFullscreenAvailable)) { no('no ad'); return; }
      if (!rewarded && Date.now() - lastAd < (kind() === 'OK' ? Math.max(AFTER, OK_GAP) : AFTER)) { no('too soon after another ad'); return; }
      var opened = false, over = false, earned = false, waitT = 0, tailT = 0;
      var end = function (ok, text) {
        if (over) return;
        over = true; stop(waitT); stop(tailT); show = null;
        if (ok || opened) lastAd = Date.now();
        adClose();
        if (ok && !opened) run('onOpen');
        if (ok && rewarded) run('onRewarded');
        if (ok || opened) run('onClose', rewarded ? ok : true);
        else refuse(text || 'no ad');
      };
      show = {
        open: function () { if (opened || over) return; opened = true; stop(waitT); run('onOpen'); },
        earn: function () { if (rewarded && opened) earned = true; },
        tail: function () { if (opened && !over && !tailT) tailT = later(function () { end(earned); }, TAIL); }
      };
      waitT = later(function () { if (!opened) end(false, 'ad timed out'); }, WAIT);
      var p;
      try { p = Promise.resolve(ads[method]()); } catch (e) { p = Promise.reject(e); }
      p.then(function (r) { end(r === true || (!rewarded && r !== false && opened)); }, function () { end(false, 'ad failed'); });
    }

    var syncT = 0, waiters = [], lastSync = -Infinity, loadFail = false, syncFail = false, reads = 0, writing = 0;
    function flush() {
      syncT = 0;
      var w = waiters, p; waiters = []; lastSync = Date.now(); syncFail = false; writing++;
      var no = function (e) { w.forEach(function (x) { x[1](e); }); };
      try { p = Promise.resolve(gp.player.sync()); } catch (e) { p = Promise.reject(e); }
      p.then(function (r) { writing--; if (r === false || syncFail) no(new Error('gamepush: sync failed')); else w.forEach(function (x) { x[0](); }); }, function (e) { writing--; no(e); });
    }
    var player = {
      getData: function () {
        var pl = gp && gp.player;
        if (!pl) return Promise.reject(new Error('gamepush: no player'));
        return new Promise(function (res, rej) {
          var t = later(function () { rej(new Error('gamepush: player is not ready')); }, READY);
          Promise.resolve(pl.ready).then(function () {
            if (!reads++ || syncT || waiters.length || writing || typeof pl.load !== 'function') return;
            loadFail = false;
            return pl.load();
          }).then(function () {
            stop(t);
            if (loadFail) throw new Error('gamepush: player was not loaded');
            var raw = pl.get(FIELD);
            if (raw === undefined || raw === null || raw === '' || raw === 0 || raw === false) return null;
            var rec = typeof raw === 'string' ? JSON.parse(raw) : raw;
            if (!rec || typeof rec !== 'object') throw new Error('gamepush: unreadable progress');
            return rec;
          }).then(res, function (e) { stop(t); rej(e); });
        });
      },
      setData: function (rec) {
        return new Promise(function (res, rej) {
          try { gp.player.set(FIELD, JSON.stringify(rec)); } catch (e) { rej(e); return; }
          waiters.push([res, rej]);
          if (!syncT) syncT = later(flush, Math.max(0, lastSync + SYNC - Date.now()));
        });
      }
    };

    function kind() { return String((gp && gp.platform && gp.platform.type) || '').toUpperCase(); }
    function pikabu() {
      var place = win.location || {}, list = [kind(), gp && gp.platform && gp.platform.tag, place.hostname, doc && doc.referrer];
      quiet(function () { list = list.concat(Array.prototype.slice.call(place.ancestorOrigins || [])); });
      return list.some(function (v) { return /pikabu/i.test(String(v || '')); });
    }
    function lang() {
      if (RUSSIAN.indexOf(kind()) >= 0 || pikabu()) return 'ru';
      return String((gp && gp.language) || 'en');
    }

    var wantPlay = false, playing = false;
    function play(on) {
      wantPlay = on;
      if (!gp || playing === on) return;
      playing = on;
      quiet(function () { if (on) gp.gameplayStart(); else gp.gameplayStop(); });
    }
    var sdk = {
      environment: {i18n: {lang: 'en', tld: 'com'}},
      uzorello: {wait: {full: ASK_FULL, rew: ASK_REW}},
      features: {
        LoadingAPI: {ready: function () { quiet(function () { gp.gameStart(); }); if (sound.all || sound.sfx) mute(); if (held) emit('game_api_pause'); }},
        GameplayAPI: {start: function () { play(true); }, stop: function () { play(false); }}
      },
      adv: {
        showFullscreenAdv: function (o) { ad(false, o && o.callbacks); },
        showRewardedVideo: function (o) { ad(true, o && o.callbacks); }
      },
      on: function (name, fn) {
        (handlers[name] = handlers[name] || []).push(fn);
        if (name === 'game_api_pause' && held) later(function () { if (held && handlers[name].indexOf(fn) >= 0) quiet(fn); }, 0);
      },
      off: function (name, fn) { handlers[name] = (handlers[name] || []).filter(function (f) { return f !== fn; }); },
      getPlayer: function () { return Promise.resolve(player); }
    };

    function attach(g) {
      gp = g;
      var on = function (target, name, fn) { quiet(function () { target.on(name, fn); }); };
      on(gp, 'pause', function () { sdkPaused = true; sync(); if (typeof gp.isPaused === 'boolean') settle(); });
      on(gp, 'resume', function () { sdkPaused = false; sync(); });
      if (gp.ads) {
        on(gp.ads, 'start', function () { if (show) adStart(); });
        on(gp.ads, 'close', function () { if (show && !typed) adClose(); });
        on(gp.ads, 'rewarded:reward', function () { if (show) show.earn(); });
        ['fullscreen:start', 'rewarded:start', 'preloader:start'].forEach(function (name) { on(gp.ads, name, function () { typed = true; adStart(); }); });
        ['fullscreen:close', 'rewarded:close', 'preloader:close'].forEach(function (name) { on(gp.ads, name, adClose); });
      }
      if (gp.player) {
        on(gp.player, 'load', function (ok) { loadFail = ok === false; });
        on(gp.player, 'sync', function (ok) { if (ok === false) syncFail = true; });
      }
      var s = gp.sounds;
      if (s) {
        sound.all = s.isMuted === true; sound.sfx = s.isSFXMuted === true; sound.music = s.isMusicMuted === true;
        [['mute', 'all', true], ['unmute', 'all', false], ['mute:sfx', 'sfx', true], ['unmute:sfx', 'sfx', false],
          ['mute:music', 'music', true], ['unmute:music', 'music', false]].forEach(function (e) {
          on(s, e[0], function () { sound[e[1]] = e[2]; mute(); });
        });
        if (sound.all || sound.sfx || sound.music) mute();
      }
      if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', function () { if (!doc.hidden) settle(); });
      sdkPaused = gp.isPaused === true;
      sync();
      if (sdkPaused) settle();
      sdk.environment.i18n.lang = lang();
      if (kind() === 'OK') sdk.uzorello.langLock = 'ru';
    }

    var state = '', wake = null, started = null;
    return {
      arrive: function (g) {
        if (state || !g) return;
        quiet(function () { attach(g); });
        state = gp ? 'ready' : 'broken';
        if (wake) wake();
      },
      init: function () {
        if (started) return started;
        started = new Promise(function (res, rej) {
          var t = later(function () { if (!state) { state = 'timeout'; wake(); } }, INIT);
          wake = function () { stop(t); if (state === 'ready') res(sdk); else rej(new Error('gamepush: SDK did not start (' + state + ')')); };
          if (state) wake();
        });
        return started;
      }
    };
  }
  if (root.__shimTest) { root.__gamepushShim = make; return; }
  var shim = make();
  root.onGPInit = shim.arrive;
  root.YaGames = {init: shim.init};
})(typeof window !== 'undefined' ? window : globalThis);
