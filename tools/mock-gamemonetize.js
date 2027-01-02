(function () {
  'use strict';
  const ls = window.localStorage;
  let cfg = {};
  try { cfg = JSON.parse(ls.getItem('mock-gamemonetize') || '{}') || {}; } catch (e) {}
  const opt = Object.assign({init: 'ok', ads: 'ok', rewarded: 'ok', ready: true, delay: 50}, cfg);
  const log = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const emit = (name, extra) => {
    log.push('event:' + name);
    const o = window.SDK_OPTIONS;
    try { if (o && o.onEvent) o.onEvent(Object.assign({name, message: 'mock', status: 'success'}, extra)); } catch (e) { console.error(e); }
  };
  function plate(text) {
    const el = document.createElement('div');
    el.id = 'mock-ad';
    el.textContent = text;
    el.style.cssText = 'position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:rgba(0,0,0,.86);color:#fff;font:600 20px system-ui,sans-serif';
    document.body.appendChild(el);
    return el;
  }
  let running = false;
  async function banner() {
    await wait(150);
    if (opt.ads === 'hang') return;
    if (opt.ads === 'fail' || opt.ads === 'soon') { if (opt.ads === 'fail') emit('AD_ERROR'); emit('SDK_GAME_START'); return; }
    running = true;
    emit('SDK_GAME_PAUSE');
    const el = plate('mock GameMonetize: interstitial');
    emit('STARTED');
    await wait(1200);
    if (opt.ads === 'stuck') return;
    el.remove();
    emit(opt.ads === 'closed' ? 'SKIPPED' : 'COMPLETE');
    emit('SDK_GAME_START');
    running = false;
  }
  function refuse(done, reason) {
    emit('SDK_REWARDED_SKIPPED', {reason});
    emit('SDK_GAME_START');
    done({rewarded: false, reason});
  }
  const sdk = {
    showBanner() { log.push('showBanner'); if (!running) banner(); else setTimeout(() => emit('SDK_GAME_START'), 0); },
    rewardedReady() { return !!opt.ready && !running; },
    showRewarded() {
      const active = !!(navigator.userActivation && navigator.userActivation.isActive);
      log.push('showRewarded:' + active);
      return new Promise(async done => {
        if (running) return refuse(done, 'busy');
        if (!active) return refuse(done, 'no_click');
        if (['no_ad', 'limit', 'not_ready', 'disabled', 'bot'].includes(opt.rewarded)) return refuse(done, opt.rewarded);
        running = true;
        await wait(150);
        if (opt.rewarded === 'hang') return;
        emit('SDK_GAME_PAUSE');
        const el = plate('mock GameMonetize: rewarded');
        emit('STARTED');
        await wait(1200);
        el.remove();
        const ok = opt.rewarded !== 'skip';
        emit(ok ? 'COMPLETE' : 'SKIPPED');
        emit(ok ? 'SDK_REWARDED_GRANTED' : 'SDK_REWARDED_SKIPPED', {reason: ok ? 'completed' : 'skipped'});
        emit('SDK_GAME_START');
        running = false;
        done({rewarded: ok, reason: ok ? 'completed' : 'skipped'});
      });
    }
  };
  window.__mock = {
    log, opt, emit,
    set(o) { try { ls.setItem('mock-gamemonetize', JSON.stringify(Object.assign({}, cfg, o))); } catch (e) {} },
    reset() { try { ls.removeItem('mock-gamemonetize'); } catch (e) {} }
  };
  log.push('init:' + JSON.stringify(window.SDK_OPTIONS && {gameId: window.SDK_OPTIONS.gameId, autoAd: window.SDK_OPTIONS.autoAd}));
  if (opt.init === 'hang') return;
  if (opt.init === 'fail') { setTimeout(() => emit('SDK_ERROR'), opt.delay); return; }
  window.sdk = sdk;
  setTimeout(() => emit('SDK_READY'), opt.delay);
})();
