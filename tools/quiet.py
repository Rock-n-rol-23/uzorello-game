# -*- coding: utf-8 -*-
"""Тестовые браузеры всегда без звука: прогоны идут на рабочем компьютере, и звук игры из них слышен в динамиках.

Браузер для любого скрипта проверки открывается только через launch() отсюда:
  - Chromium запускается с --mute-audio, Firefox — с громкостью 0 в настройках;
  - в каждую страницу любого движка до её кода ставится MUTE: всё, что страница подключает к выходу звука, идёт через узел
    усиления с нулевой громкостью, а <audio> и <video> играют с выключенным звуком. Код игры идёт по тем же веткам
    (звук «включён», контекст создан, ноты ставятся), настройка «Звук» и её проверки не меняются — до динамиков ничего не доходит.
window.__quiet считает подключения к выходу: routed — сколько прошло через глухой узел; по нему сценарий quiet в e2e.py
проверяет, что звук игры действительно перехвачен.

Язык браузера по умолчанию русский (LOCALE): игра выбирает язык по браузеру, а сценарии проверок написаны по русским подписям.
Сценарий, которому нужен другой язык, передаёт свой locale в new_context или new_page."""

LOCALE = 'ru-RU'

MUTE = r'''(()=>{
  if (window.__quiet) return;
  const q = window.__quiet = { routed: 0, media: 0 };
  if (window.AudioNode && window.AudioDestinationNode) {
    const real = AudioNode.prototype.connect, sink = new WeakMap();
    AudioNode.prototype.connect = function (to, ...a) {
      if (to instanceof AudioDestinationNode) {
        let g = sink.get(to);
        if (!g) { g = to.context.createGain(); g.gain.value = 0; real.call(g, to); sink.set(to, g); }
        q.routed++; real.call(this, g, ...a); return to;
      }
      return real.call(this, to, ...a);
    };
  }
  if (window.HTMLMediaElement) {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { this.muted = true; q.media++; return play.apply(this, arguments); };
  }
})();'''


async def launch(p, engine='chromium', **k):
    """Запустить движок Playwright без звука. p — объект async_playwright, engine — chromium | webkit | firefox."""
    if engine == 'chromium':
        k['args'] = list(k.get('args') or []) + ['--mute-audio']
    if engine == 'firefox':
        k['firefox_user_prefs'] = {**(k.get('firefox_user_prefs') or {}), 'media.volume_scale': '0.0'}
    b = await getattr(p, engine).launch(**k)
    ctx, page = b.new_context, b.new_page

    async def new_context(*a, **kw):
        kw.setdefault('locale', LOCALE)
        c = await ctx(*a, **kw)
        await c.add_init_script(MUTE)
        return c

    async def new_page(*a, **kw):
        kw.setdefault('locale', LOCALE)
        g = await page(*a, **kw)
        await g.add_init_script(MUTE)
        return g

    b.new_context, b.new_page = new_context, new_page
    b.quiet = True
    return b
