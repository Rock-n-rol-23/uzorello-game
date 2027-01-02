(function (root) {
  'use strict';
  function make(opt) {
    opt = Object.assign({init: 'ok', ads: 'ok', type: 'CUSTOM', tag: '', lang: 'en', player: 'ok', progress: '', time: 1200, result: true}, opt);
    const log = [], wait = ms => new Promise(r => setTimeout(r, ms));
    const bus = () => { const m = {}; return {on(n, f) { (m[n] = m[n] || []).push(f); }, emit(n, v) { (m[n] || []).slice().forEach(f => f(v)); }}; };
    const main = bus(), ads = bus(), sounds = bus(), players = bus(), fields = {progress: opt.progress}, server = {};
    function plate(text) {
      if (!root.document || !root.document.body) return {remove() {}};
      const el = root.document.createElement('div');
      el.id = 'mock-ad';
      el.textContent = text;
      el.style.cssText = 'position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:rgba(0,0,0,.86);color:#fff;font:600 20px system-ui,sans-serif';
      root.document.body.appendChild(el);
      return el;
    }
    const FLAG = {'': 'isMuted', sfx: 'isSFXMuted', music: 'isMusicMuted'};
    const sound = name => { const q = name.split(':'); gp.sounds[FLAG[q[1] || '']] = q[0] === 'mute'; sounds.emit(name); };
    let inAd = false;
    async function ad(kind) {
      log.push('show:' + kind);
      if (inAd) log.push('bad:' + kind + ' during ad');
      if (opt.ads === 'hang') return new Promise(() => {});
      await wait(20);
      if (opt.ads === 'reject') throw new Error('mock: ad rejected');
      if (opt.ads === 'nofill') return false;
      inAd = true;
      gp.isPaused = true; main.emit('pause'); sound('mute'); ads.emit('start'); ads.emit(kind + ':start');
      const el = plate('mock GamePush: ' + kind);
      if (opt.ads === 'stuck') { await wait(opt.time); el.remove(); return new Promise(() => {}); }
      await wait(opt.time);
      el.remove();
      inAd = false;
      const ok = opt.ads !== 'closed';
      if (ok && kind === 'rewarded') ads.emit('rewarded:reward');
      if (opt.ads !== 'lost') { ads.emit(kind + ':close', ok); ads.emit('close', ok); }
      sound('unmute'); gp.isPaused = false;
      if (opt.ads !== 'lost') main.emit('resume');
      return ok ? opt.result : false;
    }
    const ready = opt.player === 'fail' ? Promise.reject(new Error('mock: player failed')) : opt.player === 'hang' ? new Promise(() => {}) : wait(opt.player === 'slow' ? opt.slow || 300 : 10);
    ready.catch(() => {});
    const gp = {
      language: opt.lang, isPaused: false,
      platform: {type: opt.type, tag: opt.tag},
      player: {
        ready, on: players.on,
        get(k) { log.push('get:' + k); if (opt.player === 'broken') throw new Error('mock: no field'); return fields[k]; },
        set(k, v) { log.push('set:' + k); if (opt.player === 'broken') throw new Error('mock: no field'); fields[k] = v; },
        load() {
          log.push('load');
          if (opt.player === 'offline') return Promise.reject(new Error('mock: offline'));
          return wait(10).then(() => { if (server.progress !== undefined) fields.progress = server.progress; players.emit('load', opt.player !== 'noload'); });
        },
        sync() {
          log.push('sync');
          if (opt.player === 'offline') return Promise.reject(new Error('mock: offline'));
          return wait(10).then(() => { players.emit('sync', opt.player !== 'nosync'); });
        }
      },
      ads: {
        isFullscreenAvailable: opt.ads !== 'none', isRewardedAvailable: opt.ads !== 'none', on: ads.on,
        showFullscreen: () => ad('fullscreen'), showRewardedVideo: () => ad('rewarded')
      },
      sounds: {isMuted: !!opt.muted, isSFXMuted: !!opt.sfxMuted, isMusicMuted: !!opt.musicMuted, on: sounds.on},
      on: main.on,
      gameStart() { log.push('gameStart'); },
      gameplayStart() { log.push('gameplayStart'); },
      gameplayStop() { log.push('gameplayStop'); }
    };
    return {
      log, opt, gp, fields, server,
      emit(name) { log.push(name); if (name === 'pause') gp.isPaused = true; if (name === 'resume') gp.isPaused = false; main.emit(name); },
      ad(name, v) { ads.emit(name, v); },
      sound,
      player(name, v) { players.emit(name, v); }
    };
  }
  if (root.__shimTest) { root.__gamepushMock = make; return; }
  let cfg = {};
  try { cfg = JSON.parse(root.localStorage.getItem('mock-gamepush') || '{}') || {}; } catch (e) {}
  const mock = make(cfg);
  root.__mock = Object.assign(mock, {
    set(o) { try { root.localStorage.setItem('mock-gamepush', JSON.stringify(Object.assign({}, cfg, o))); } catch (e) {} },
    reset() { try { root.localStorage.removeItem('mock-gamepush'); } catch (e) {} }
  });
  if (mock.opt.init === 'hang') return;
  setTimeout(() => { if (typeof root.onGPInit === 'function') root.onGPInit(mock.gp); }, mock.opt.init === 'late' ? 6000 : 50);
})(typeof window !== 'undefined' ? window : globalThis);
