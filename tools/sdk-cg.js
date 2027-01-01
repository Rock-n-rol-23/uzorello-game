(function (root) {
  'use strict';
  function make(sdk, opt) {
    opt = opt || {};
    var num = function (v, d) { return v === undefined ? d : v; };
    var INIT = num(opt.init, 20000), STEP = num(opt.step, 1100), REST = num(opt.rest, 180000), ASK = num(opt.ask, 60000), KEY = 'uzorello';
    var target = opt.target || root, handlers = {}, cg = null;
    var quiet = function (fn) { try { return fn(); } catch (e) {} };
    var away = function () { return !!quiet(function () { return root.document && root.document.hidden; }); };
    var code = function (e) { return String((e && e.code) || 'other'); };
    var wrap = function (e, text) { var r = new Error('cg: ' + (text || code(e)) + (e && e.message ? ' (' + e.message + ')' : '')); r.code = code(e); return r; };

    var want = false, told = false, sentAt = {start: -Infinity, stop: -Infinity}, timer = 0;
    function sync() {
      root.clearTimeout(timer); timer = 0;
      if (want === told || (!want && away())) return;
      var name = want ? 'start' : 'stop', left = sentAt[name] + STEP - Date.now();
      if (left > 0) { timer = root.setTimeout(sync, left); return; }
      told = want; sentAt[name] = Date.now();
      quiet(function () { cg.game[name === 'start' ? 'gameplayStart' : 'gameplayStop'](); });
    }

    function adsOff() {
      if (api.uzorello.ads === false) return;
      api.uzorello.ads = false;
      quiet(function () { target.dispatchEvent(new root.CustomEvent('uzorello:ads', {detail: {on: false}})); });
    }
    var rewAt = -Infinity;
    function ad(type, cb) {
      cb = cb || {};
      if (api.uzorello.ads === false) { root.setTimeout(function () { if (cb.onError) { var e = new Error('cg: adsDisabled'); e.code = 'adsDisabled'; e.unopened = true; cb.onError(e); } if (cb.onClose) cb.onClose(false); }, 0); return; }
      if (type === 'midgame' && Date.now() - rewAt < REST) { root.setTimeout(function () { if (cb.onClose) cb.onClose(false); }, 0); return; }
      var opened = false, over = false;
      var fail = function (e) {
        if (over) return;
        over = true;
        if (code(e) === 'adsDisabled') adsOff();
        var err = wrap(e);
        if (!opened) err.unopened = true;
        if (cb.onError) cb.onError(err);
        if (cb.onClose) cb.onClose(false);
      };
      try {
        var p = cg.ad.requestAd(type, {
          adStarted: function () { if (over || opened) return; opened = true; if (cb.onOpen) cb.onOpen(); },
          adFinished: function () {
            if (over) return;
            over = true;
            if (type === 'rewarded') { rewAt = Date.now(); if (cb.onRewarded) cb.onRewarded(); }
            if (cb.onClose) cb.onClose(true);
          },
          adError: fail
        });
        if (p && typeof p.then === 'function') p.then(null, fail);
      } catch (e) { fail(e); }
    }

    var seen = null, lastTry = null;
    var off = function (e) { return code(e) === 'dataModuleDisabled'; };
    var player = {
      getData: function () {
        var raw;
        try { raw = cg.data.getItem(KEY); } catch (e) { return off(e) ? Promise.resolve({}) : Promise.reject(wrap(e)); }
        seen = raw === undefined ? null : raw;
        var d = quiet(function () { return JSON.parse(raw); });
        return Promise.resolve(d && typeof d === 'object' ? d : {});
      },
      setData: function (data) {
        try {
          var cur = cg.data.getItem(KEY), str = JSON.stringify(data);
          if (cur !== null && cur !== undefined && cur !== seen && cur !== lastTry) return Promise.reject(new Error('cg: cloud save changed, reload needed'));
          lastTry = str;
          cg.data.setItem(KEY, str);
          seen = str;
          return Promise.resolve();
        } catch (e) { return off(e) ? Promise.resolve() : Promise.reject(wrap(e)); }
      }
    };

    var muted = false;
    function mute(s) {
      var on = !!(s && s.muteAudio);
      if (on === muted) return;
      muted = on;
      quiet(function () { target.dispatchEvent(new root.CustomEvent('uzorello:mute', {detail: {on: on}})); });
    }

    var api = {
      environment: {i18n: {lang: 'en', tld: 'com'}},
      uzorello: opt.ads === false ? {adGap: 0, wait: {full: ASK, rew: ASK}, ads: false} : {adGap: 0, wait: {full: ASK, rew: ASK}},
      features: {
        LoadingAPI: {ready: function () { quiet(function () { cg.game.loadingStop(); }); }},
        GameplayAPI: {start: function () { want = true; sync(); }, stop: function () { want = false; sync(); }},
        Happy: {ping: function () { quiet(function () { cg.game.happytime(); }); }}
      },
      adv: {
        showFullscreenAdv: function (o) { ad('midgame', o && o.callbacks); },
        showRewardedVideo: function (o) { ad('rewarded', o && o.callbacks); }
      },
      on: function (name, fn) { (handlers[name] = handlers[name] || []).push(fn); },
      off: function (name, fn) { handlers[name] = (handlers[name] || []).filter(function (f) { return f !== fn; }); },
      getPlayer: function () { return Promise.resolve(player); }
    };

    function ready(s) {
      var env = s.environment;
      if (env !== 'crazygames' && env !== 'local') throw new Error('cg: SDK is not available (' + env + ')');
      cg = s;
      var loc = quiet(function () { return cg.user.systemInfo.locale; });
      if (loc && typeof loc === 'string') api.environment.i18n.lang = loc;
      quiet(function () { cg.game.loadingStart(); });
      quiet(function () { cg.game.addSettingsChangeListener(mute); });
      mute(quiet(function () { return cg.game.settings; }));
      quiet(function () { root.document.addEventListener('visibilitychange', function () { root.setTimeout(sync, 0); }); });
      return api;
    }

    return {
      init: function () {
        return new Promise(function (res, rej) {
          var late = false;
          var t = root.setTimeout(function () { late = true; rej(new Error('cg: SDK timed out')); }, INIT);
          Promise.resolve().then(function () { return typeof sdk === 'function' ? sdk() : sdk; })
            .then(function (s) { return Promise.resolve(s.init()).then(function () { return s; }); })
            .then(function (s) { if (!late) { var a = ready(s); root.clearTimeout(t); res(a); } })
            .catch(function (e) { root.clearTimeout(t); rej(e instanceof Error ? e : wrap(e, 'init failed')); });
        });
      }
    };
  }
  if (root.__shimTest) { root.__cgShim = make; return; }
  root.YaGames = make(function () {
    return new Promise(function (res, rej) {
      var t = 0;
      var look = function () {
        var s = root.CrazyGames && root.CrazyGames.SDK;
        if (s) { root.clearInterval(t); res(s); return true; }
        if (root.__cgFail) { root.clearInterval(t); rej(new Error('cg: SDK script failed to load')); return true; }
        return false;
      };
      if (!look()) { t = root.setInterval(look, 50); root.setTimeout(function () { root.clearInterval(t); }, 20000); }
    });
  }, {ads: root.UZORELLO_ADS === false ? false : undefined});
})(typeof window !== 'undefined' ? window : globalThis);
