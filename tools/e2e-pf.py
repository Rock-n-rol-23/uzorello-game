# -*- coding: utf-8 -*-
# Проверка сборок площадок живыми нажатиями: motion-python tools/e2e-pf.py [имена сценариев через запятую]
# Скрипт сам собирает сборки с макетами площадок (dist/yandex-dev, dist/vk-dev), архивные сборки (dist/yandex, dist/vk) и страницу для сети
# (dist/web-check), поднимает для каждой свой сервер и гасит его в конце. Браузер — только без звука (tools/quiet.py).
# Что проверяется: язык и его выбор, четыре окна на двух языках, подсказка о полке на №2, видео за помощь, показ между раскладами,
# облачная запись, пауза площадки, сборка для VK, отсутствие чужих запросов и ошибок в архивных сборках, воронка событий.
# Снимки экрана для отчёта ложатся в docs/launch/.
import asyncio, json, os, subprocess, sys, time
from playwright.async_api import async_playwright
from quiet import launch   # браузер только без звука: прогоны идут на рабочем компьютере

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ONLY = sys.argv[1].split(',') if len(sys.argv) > 1 else None
SITES = {'src': ('.', 8795), 'ya': ('dist/yandex-dev', 8796), 'vk': ('dist/vk-dev', 8797), 'yar': ('dist/yandex', 8798), 'vkr': ('dist/vk', 8799), 'web': ('dist/web-check', 8800)}
BASE = {k: f'http://localhost:{p}/' for k, (_, p) in SITES.items()}
SHOTS = os.path.join(ROOT, 'docs', 'launch')
SIZES = [(375, 667), (390, 844), (844, 390), (1440, 900)]
SHELF2 = {'ru': 'Если нужная плитка закрыта, отложите светлую на полку — потом соберёте пару.', 'en': 'If a tile is blocked, park a light tile on the shelf to match it later.'}
TITLE = {'ru': 'Узорелло — найди пару', 'en': 'Uzorello: Tile Pairs'}
# видимая точка элемента: та, в которую попадёт палец
PT = '''sel=>{const e=document.querySelector(sel);if(!e)return null;const f=e.querySelector('.t-face')||e,r=f.getBoundingClientRect();
 for(const fy of [.5,.8,.2,.92,.08,.65,.35])for(const fx of [.5,.85,.15,.94,.06,.7,.3]){const x=r.left+r.width*fx,y=r.top+r.height*fy,h=document.elementFromPoint(x,y);if(h&&e.contains(h))return [x,y]}return null}'''
# часы: window.name в миллисекундах сдвигает дату, таймеры идут как обычно
CLOCK = '''(()=>{const R=Date,off=()=>+(window.name||0);class D extends R{constructor(...a){a.length?super(...a):super(R.now()+off())}static now(){return R.now()+off()}}window.Date=D})();'''
LEARN = "{'tiles-learn':{first:1,idle:1,other:1,top:1,side:1,level:9,askMore:1,askShuffle:1,slot1:1,series:1,put:1,back:1,selfPick:'x',shelf2:1}}"
# всё, что видно игроку, стоит внутри окна: страница не прокручивается, кнопки рамки и плитки не обрезаны
FIT = """(()=>{const W=innerWidth,H=innerHeight,d=document.documentElement,bad=[];
 if(d.scrollWidth>W+1||d.scrollHeight>H+1)bad.push('страница шире или выше окна: '+d.scrollWidth+'×'+d.scrollHeight);
 for(const e of document.querySelectorAll('#g-frame [data-act], #g-board .tile, #g-shelf .tile, #g-tip text, #g-card [data-act], #g-card text')){const r=e.getBoundingClientRect();if(!r.width)continue;
  if(r.left<-1||r.top<-1||r.right>W+1||r.bottom>H+1)bad.push((e.getAttribute('data-act')||e.getAttribute('class')||e.tagName)+' за краем окна: '+[r.left,r.top,r.right,r.bottom].map(Math.round))}
 return bad.slice(0,4)})()"""
FIT_SCR = """(()=>{const S=document.getElementById('scr'),W=innerWidth,bad=[];if(S.scrollWidth>S.clientWidth+1)bad.push('экран шире окна: '+S.scrollWidth+'>'+S.clientWidth);
 for(const e of S.querySelectorAll('button')){const r=e.getBoundingClientRect();if(r.left<-1||r.right>W+1)bad.push('кнопка за краем: '+e.textContent.trim().slice(0,30))}return bad.slice(0,4)})()"""
TIP = "[...document.querySelectorAll('#g-tip text')].map(e=>e.textContent).join(' ').replace(/\\s+/g,' ').trim()"
CARD = "[...document.querySelectorAll('#g-card text')].map(e=>e.textContent).join(' ').replace(/\\s+/g,' ').trim()"
class Fail(Exception): pass
def need(ok, what):
    if not ok: raise Fail(what)
def squeeze(s): return ''.join(s.split())

class G:
    def __init__(s, page, c): s.p = page; s.c = c; s.errs = []; s.bad = []; s.urls = []
    async def ev(s, js): return await s.p.evaluate(js)
    async def wait(s, ms): await s.p.wait_for_timeout(ms)
    async def until(s, js, ms=8000, what=''):
        try: await s.p.wait_for_function(js, timeout=ms)
        except Exception: raise Fail('не дождались: ' + (what or js))
    async def st(s): return json.loads(await s.ev("JSON.stringify({n:__tiles.state().gone.filter(x=>!x).length,shelf:__tiles.state().shelf,cap:__tiles.state().cap,card:__tiles.card(),mode:__tiles.mode(),lvl:__tiles.level(),scr:__tiles.scr(),ad:__tiles.ad()})"))
    async def click(s, sel):
        if sel.startswith('#g-card'): await s.wait(380)     # первые 350 мс карточка нажатий не принимает
        q = await s.ev(f'({PT})({json.dumps(sel)})')
        if not q: raise Fail('не нажать ' + sel + f': на экране {await s.st()}, подсказка «{await s.ev(TIP)}»')
        await s.p.mouse.click(*q)
    async def tap(s, a, **k):
        await s.wait(380); sel = '#scr [data-scr="%s"]' % a + ''.join('[data-%s="%s"]' % q for q in k.items())
        q = await s.ev(f"(sel=>{{const e=document.querySelector(sel);if(!e)return null;e.scrollIntoView({{block:'center'}});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}})({json.dumps(sel)})")
        if not q: raise Fail('на экране нет ' + sel)
        await s.p.mouse.click(*q)
    async def tile(s, i): await s.click(f'.tile[data-id="{i}"]')
    async def pair(s, a, b):
        n = await s.ev('PURE.moves(__tiles.state()).length'); await s.tile(a); await s.tile(b)
        if await s.ev('PURE.moves(__tiles.state()).length') == n: raise Fail(f'пара {a}-{b} не ушла: {await s.st()}')
    async def shelf(s, a):
        k = (await s.st())['shelf']; await s.tile(a)
        try: await s.p.wait_for_function(f"(()=>{{const q=document.querySelector('rect.slot[data-cell=\"{len(k)}\"]');if(!q)return true;const r=q.getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===q}})()", timeout=1500)
        except Exception: pass
        await s.click(f'rect.slot[data-cell="{len(k)}"]'); await s.wait(600)
    async def solve(s):
        # живыми нажатиями, по ходам решателя
        for m in await s.ev('PURE.solve(__tiles.state(),20000).moves'):
            await (s.pair(m['a'], m['b']) if m['t'] == 'pair' else s.shelf(m['a']))
    async def quick(s):
        # без нажатий: весь расклад ходами решателя сразу
        need(await s.ev("__tiles.play(PURE.solve(__tiles.state(),200000).moves)"), 'решатель не разобрал расклад')
    async def won(s):
        try: await s.until("__tiles.card()==='done'", what='карточка победы')
        except Fail as x: raise Fail(f'{x}; на экране {await s.st()}')
    async def next(s):
        await s.click('#g-card [data-act="next"]')
    async def settings(s):
        await s.click('#g-frame [data-act="menu"]'); await s.until("__tiles.card()==='menu'", what='пауза'); await s.click('#g-card [data-act="settings"]'); await s.until("__tiles.scr()==='settings'", what='настройки'); await s.wait(380)
    async def ls(s, k): return json.loads(await s.ev(f"JSON.stringify(localStorage.getItem('{k}'))"))
    async def shot(s, name):
        os.makedirs(SHOTS, exist_ok=True); await s.p.screenshot(path=os.path.join(SHOTS, name))
    def clean(s, own):
        # ни ошибок страницы, ни отказов сети, ни запросов мимо своего адреса или к своему серверу игры
        need(not s.errs, 'ошибка в игре: ' + ' | '.join(s.errs[:3]))
        need(not s.bad, 'запрос без ответа или с отказом: ' + ' | '.join(s.bad[:3]))
        out = [u for u in s.urls if not u.startswith(own) and not u.startswith('data:')]
        need(not out, 'запрос мимо своего адреса: ' + ' | '.join(out[:3]))
        hit = [u for u in s.urls if any(w in u for w in ('offers.json', 'rate.js', 'collect', 'build-check', 'metrika'))]
        need(not hit, 'запрос, которого в сборке площадки быть не должно: ' + ' | '.join(hit[:3]))

async def opened(b, site, w=375, h=667, q='', ls=None, mock=None, init='', **k):
    c = await b.new_context(viewport={'width': w, 'height': h}, **k)
    p = await c.new_page(); g = G(p, c)
    p.on('pageerror', lambda e: g.errs.append(str(e)[:300]))
    p.on('console', lambda m: g.errs.append('console: ' + m.text[:300]) if m.type == 'error' else None)
    p.on('request', lambda r: g.urls.append(r.url))
    p.on('requestfailed', lambda r: g.bad.append(r.url))
    p.on('response', lambda r: g.bad.append(f'{r.status} {r.url}') if r.status >= 400 else None)
    await p.add_init_script(CLOCK + init)
    seed = dict(mock or {})
    js = "if(!sessionStorage.z){sessionStorage.z=1;" + (f"const o=({ls});for(const k in o)localStorage.setItem(k,typeof o[k]=='string'?o[k]:JSON.stringify(o[k]));" if ls else '') + ''.join(f"localStorage.setItem({json.dumps(key)},{json.dumps(json.dumps(v))});" for key, v in seed.items()) + "}"
    await p.add_init_script(js)
    await p.goto(BASE[site] + q); await p.wait_for_timeout(600)
    return g
# сборка с макетом: площадка ответила, ручки для проверки на месте
async def ready(g):
    await g.until("typeof __tiles==='object'&&__tiles.state()", what='игра не запустилась'); need(await g.ev('__tiles.pf.on'), 'площадка не ответила игре')

# ---------- язык без площадки ----------
async def s_lang(b):
    for loc, want in (('pt-BR', 'en'), ('de-DE', 'en'), ('es-ES', 'en'), ('en-US', 'en'), ('ru-RU', 'ru'), ('uk-UA', 'ru'), ('kk-KZ', 'ru')):
        g = await opened(b, 'src', locale=loc)
        got = await g.ev('document.documentElement.lang'); need(got == want and await g.ev('document.title') == TITLE[want], f'язык браузера {loc}: игра на «{got}», нужен «{want}»')
        need(not g.errs, 'ошибка в игре: ' + ' | '.join(g.errs[:2])); await g.c.close()
    g = await opened(b, 'src', q='?lang=en', locale='ru-RU'); need(await g.ev('document.documentElement.lang') == 'en', '?lang=en не включил английский'); await g.c.close()
    # выбор в «Настройках»: без перезагрузки, запоминается, перенос прогресса вне площадки на месте
    g = await opened(b, 'src', locale='ru-RU'); await g.settings()
    need(await g.ev("!!document.querySelector('#scr [data-scr=\"move\"]')"), 'вне площадки пропал «Перенос прогресса»')
    need(await g.ev("document.querySelector('#scr [data-scr=\"lang\"][data-v=\"ru\"]').getAttribute('aria-pressed')") == 'true', 'кнопка «Русский» не отмечена')
    await g.tap('lang', v='en'); await g.wait(200)
    need(await g.ev('document.documentElement.lang') == 'en' and await g.ev('document.title') == TITLE['en'], 'язык не сменился без перезагрузки')
    need('Settings' in await g.ev("document.getElementById('scr').textContent") and 'Настройки' not in await g.ev("document.getElementById('scr').textContent"), 'экран настроек остался на прежнем языке')
    need(await g.ev("document.querySelector('#scr [data-scr=\"lang\"][data-v=\"en\"]').getAttribute('aria-pressed')") == 'true', 'кнопка English не отмечена')
    need(await g.ls('tiles-lang') == 'en', 'выбор языка не записан')
    need('Undo' in await g.ev("document.getElementById('g-frame').textContent"), 'рамка игры осталась на прежнем языке')
    await g.p.reload(); await g.wait(500); need(await g.ev('document.documentElement.lang') == 'en', 'после перезагрузки язык вернулся')
    need(not g.errs, 'ошибка в игре: ' + ' | '.join(g.errs[:2])); await g.c.close()

# ---------- четыре окна, два языка: №1, подсказка о полке на №2, настройки, запись после перезагрузки ----------
async def window(b, w, h, lang):
    g = await opened(b, 'ya', w, h, mock={'mock-sdk': {'lang': lang}}); await ready(g)
    need(await g.ev('document.documentElement.lang') == lang and await g.ev('document.title') == TITLE[lang], f'{w}×{h} {lang}: язык площадки не принят')
    bad = await g.ev(FIT); need(not bad, f'{w}×{h} {lang}, №1: {bad}')
    await g.solve(); await g.won(); bad = await g.ev(FIT); need(not bad, f'{w}×{h} {lang}, карточка победы: {bad}')
    await g.next(); await g.until('__tiles.level()===2&&!__tiles.card()', what='№2'); await g.wait(500)
    tip = await g.ev(TIP); need(squeeze(tip) == squeeze(SHELF2[lang]), f'{w}×{h} {lang}: на №2 нет подсказки о полке, в полосе «{tip}»')
    bad = await g.ev(FIT); need(not bad, f'{w}×{h} {lang}, №2 с подсказкой: {bad}')
    if (w, h, lang) == (375, 667, 'ru'): await g.shot('n2-shelf-banner-ru-375x667.png')
    if lang == 'en' and (w, h) in ((390, 844), (844, 390)): await g.shot(f'n2-en-{w}x{h}.png')
    if (w, h, lang) == (1440, 900, 'ru'): await g.shot('n2-ru-1440x900.png')
    m = (await g.ev('PURE.solve(__tiles.state(),20000).moves'))[0]
    await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(700)
    tip = await g.ev(TIP); need(squeeze(SHELF2[lang]) not in squeeze(tip), f'{w}×{h} {lang}: подсказка о полке не ушла после первого хода')
    need((await g.ls('tiles-learn')).find('shelf2') > 0, 'подсказка о полке не отмечена показанной')
    left = (await g.st())['n']
    await g.settings(); bad = await g.ev(FIT_SCR); need(not bad, f'{w}×{h} {lang}, настройки: {bad}')
    need(not await g.ev("!!document.querySelector('#scr [data-scr=\"move\"]')"), 'на площадке остался «Перенос прогресса»')
    need(await g.ev("document.querySelectorAll('#scr [data-scr=\"lang\"]').length") == 2, 'в настройках нет выбора языка')
    if (w, h) == (375, 667) or (lang == 'en' and (w, h) in ((390, 844), (844, 390))): await g.shot(f'settings-{lang}-{w}x{h}.png')
    other = 'en' if lang == 'ru' else 'ru'
    await g.tap('lang', v=other); await g.wait(250)
    need(await g.ev('document.documentElement.lang') == other and await g.ev('document.title') == TITLE[other], f'{w}×{h}: язык не сменился на {other}')
    # текст для экранного диктора не остаётся на прежнем языке
    lv = await g.ev("document.getElementById('live').textContent"); need(not (other == 'en' and any('а' <= ch <= 'я' or ch == 'ё' for ch in lv.lower())), f'{w}×{h}: после смены языка диктору остался прежний текст: {lv[:60]}')
    bad = await g.ev(FIT_SCR); need(not bad, f'{w}×{h} {other}, настройки после смены языка: {bad}')
    await g.tap('lang', v=lang); await g.wait(250)
    await g.p.reload(); await ready(g); await g.wait(400)
    s = await g.st(); need(s['lvl'] == 2 and s['n'] == left and await g.ev('document.documentElement.lang') == lang, f'{w}×{h} {lang}: после перезагрузки {s}, было плиток {left}')
    bad = await g.ev(FIT); need(not bad, f'{w}×{h} {lang}, после перезагрузки: {bad}')
    need('ready' in await g.ev('__mock.log'), 'площадке не сообщено о готовности игры')
    g.clean(BASE['ya']); await g.c.close()
async def s_win_ru(b):
    for w, h in SIZES: await window(b, w, h, 'ru')
async def s_win_en(b):
    for w, h in SIZES: await window(b, w, h, 'en')

# ---------- показ между раскладами ----------
async def s_inter(b):
    # часы сдвинуты на 200 с: условие по времени выполнено, остаётся запрет на №1 и №2
    g = await opened(b, 'ya', ls=LEARN); await ready(g); await g.ev("window.name='200000'")
    full = lambda: g.ev("__mock.log.filter(x=>x==='adv.full').length")
    for n in (1, 2):
        await g.quick(); await g.won(); await g.next(); await g.until(f'__tiles.level()==={n + 1}&&!__tiles.card()', what=f'№{n + 1}'); need(await full() == 0, f'показ после №{n}: на первых двух раскладах его быть не должно')
    await g.quick(); await g.won(); await g.wait(300); need(await g.ev('__mock.playing') is False, 'карточка победы открыта, а площадке сообщено, что партия идёт')
    await g.next(); await g.until("!!document.getElementById('mock-ad')", what='показ после №3')
    s = await g.st(); need(s['ad']['on'] and s['ad']['hushed'] and s['lvl'] == 3, f'во время показа игра не остановлена: {s}')
    need(await g.ev("document.getElementById('stage').hasAttribute('inert')"), 'во время показа поле принимает ввод')
    await g.until('__tiles.level()===4&&!__tiles.ad().on', what='№4 после показа'); need(await full() == 1, 'показ между раскладами вызван не один раз')
    await g.wait(700); need(await g.ev('__mock.playing') is True and not await g.ev("document.getElementById('stage').hasAttribute('inert')"), 'после показа партия не продолжилась')
    need([e for e in json.loads(await g.ls('uzorello-funnel')) if e['e'] == 'ad_interstitial'][0]['shown'] == 1, 'показ не попал в воронку')
    # следующий переход — раньше чем через 180 с: показа нет
    await g.quick(); await g.won(); await g.next(); await g.until('__tiles.level()===5&&!__tiles.card()', what='№5'); need(await full() == 1, 'второй показ раньше чем через 180 с')
    # прошло ещё 200 с: показ снова возможен, теперь перед началом заново
    await g.ev("window.name='400000'"); m = (await g.ev('PURE.solve(__tiles.state(),20000).moves'))[0]
    await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(600)
    # длинная подсказка на узком экране ложится поверх шапки: кнопка паузы возвращается, когда подсказка уходит
    await g.until("document.querySelector('#g-frame [data-act=\"menu\"]').getBoundingClientRect().width>0", ms=15000, what='кнопка паузы в шапке')
    await g.click('#g-frame [data-act="menu"]'); await g.until("__tiles.card()==='menu'"); await g.click('#g-card [data-act="restart"]'); await g.wait(900); await g.click('#g-card [data-act="restart"]')
    await g.until("__mock.log.filter(x=>x==='adv.full').length===2", what='показ перед началом заново'); await g.until('!__tiles.ad().on&&!__tiles.card()', what='расклад заново после показа')
    need((await g.st())['lvl'] == 5 and await g.ev('!__tiles.state().prev'), 'расклад не начался заново')
    g.clean(BASE['ya']); await g.c.close()
    # без сдвига часов: сеанс моложе 180 с — показа нет и на №3
    g = await opened(b, 'ya', q='?level=3', ls=LEARN); await ready(g); await g.quick(); await g.won(); await g.next(); await g.until('__tiles.level()===4&&!__tiles.card()', what='№4')
    need(await g.ev("__mock.log.filter(x=>x==='adv.full').length") == 0, 'показ в первые 180 с сеанса'); await g.c.close()
    # площадке нечего показать: переход не задерживается
    g = await opened(b, 'ya', q='?level=3', ls=LEARN, mock={'mock-sdk': {'ads': 'close'}}); await ready(g); await g.ev("window.name='200000'"); await g.quick(); await g.won(); await g.wait(400)
    t = time.time(); await g.p.mouse.click(*(await g.ev(f'({PT})("#g-card [data-act=\\"next\\"]")'))); await g.until('__tiles.level()===4&&!__tiles.card()', what='№4 после отказа площадки'); dt = time.time() - t
    need(await g.ev("__mock.log.filter(x=>x==='adv.full').length") == 1 and dt < 1.5, f'отказ площадки задержал переход на {dt:.1f} с'); await g.c.close()
    # куплено «без рекламы между раскладами»: показа нет
    g = await opened(b, 'ya', q='?level=3', ls=LEARN[:-1] + ",'tiles-noads':'1'}"); await ready(g); await g.ev("window.name='200000'"); await g.quick(); await g.won(); await g.next(); await g.until('__tiles.level()===4&&!__tiles.card()', what='№4')
    need(await g.ev("__mock.log.filter(x=>x==='adv.full').length") == 0, 'показ у игрока с покупкой «без рекламы»'); await g.c.close()
    # площадка молчит: игра ждёт на карточке со строкой ожидания и начинает расклад только по истечении срока — иначе показ открылся бы посреди партии
    g = await opened(b, 'ya', q='?level=3', ls=LEARN, mock={'mock-sdk': {'ads': 'silent'}}); await ready(g); await g.ev("window.name='200000'"); await g.ev('__tiles.pf.patience.full=2600'); await g.quick(); await g.won(); await g.wait(400)
    t = time.time(); await g.p.mouse.click(*(await g.ev(f'({PT})("#g-card [data-act=\\"next\\"]")'))); await g.until("!!document.getElementById('wait')", ms=3000, what='строка ожидания')
    s = await g.st(); need(s['lvl'] == 3 and s['card'] == 'done' and s['ad']['on'] and 'загрузка' in await g.ev("document.getElementById('wait').textContent"), f'пока площадка молчит, игра не ждёт на карточке: {s}')
    bad = await g.ev("(()=>{const r=document.getElementById('wait').getBoundingClientRect();return r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight||r.width<40})()"); need(not bad, 'строка ожидания не помещается в окне')
    await g.until('__tiles.level()===4&&!__tiles.card()', ms=6000, what='№4 после молчания площадки'); dt = time.time() - t
    need(2.3 < dt < 4.5 and not await g.ev("!!document.getElementById('wait')") and not (await g.st())['ad']['on'], f'молчание площадки: переход через {dt:.1f} с или строка ожидания осталась'); await g.c.close()
    # показ открылся позже, чем игра ждала: отменить его площадка не даёт — игра встаёт на паузу, показ идёт в счёт частоты и в воронку
    g = await opened(b, 'ya', q='?level=3', ls=LEARN, mock={'mock-sdk': {'ads': 'late'}}); await ready(g); await g.ev("window.name='200000'"); await g.ev('__tiles.pf.patience.full=500'); await g.quick(); await g.won(); await g.wait(400)
    await g.p.mouse.click(*(await g.ev(f'({PT})("#g-card [data-act=\\"next\\"]")'))); await g.until('__tiles.level()===4&&!__tiles.card()', what='№4'); need(not await g.ev("!!document.getElementById('mock-ad')"), 'показ открылся раньше срока')
    await g.until("!!document.getElementById('mock-ad')", what='опоздавший показ'); s = await g.st(); need(s['ad']['on'] and s['ad']['hushed'], f'опоздавший показ не остановил игру: {s}')
    await g.until("!document.getElementById('mock-ad')&&!__tiles.ad().on", what='конец опоздавшего показа'); c = await g.ev('__tiles.adClock()'); need(await g.ev('Date.now()') - c['full'] < 3000, f'опоздавший показ не засчитан: {c}')
    ev = [(e['shown'], e.get('late')) for e in json.loads(await g.ls('uzorello-funnel')) if e['e'] == 'ad_interstitial']; need(ev == [(0, None), (1, 1)], f'опоздавший показ в воронке: {ev}')
    # через 62 с — следующая победа: второго показа нет (180 с считаются от опоздавшего)
    await g.ev("window.name='262000'"); await g.quick(); await g.won(); await g.next(); await g.until('__tiles.level()===5&&!__tiles.card()', what='№5'); await g.wait(2200)
    need(await g.ev("__mock.log.filter(x=>x==='adv.full').length") == 1, 'после опоздавшего показа следующий пошёл раньше чем через 180 с'); await g.c.close()

# ---------- видео за помощь ----------
async def s_rew(b):
    g = await opened(b, 'ya', q='?level=3', ls=LEARN); await ready(g)
    rew = lambda: g.ev("__mock.log.filter(x=>x==='adv.rew').length")
    await g.click('#g-frame [data-act="more"]'); await g.until("__tiles.card()==='askMore'", what='карточка третьего места')
    t = await g.ev(CARD); need('за видео' in t and 'рекламный ролик' in t, 'на карточке третьего места не сказано про видео: ' + t)
    bad = await g.ev(FIT); need(not bad, f'карточка «место за видео»: {bad}'); await g.wait(400); await g.shot('slot-video-ru-375x667.png')
    await g.click('#g-card [data-act="moreDo"]'); await g.until("!!document.getElementById('mock-ad')", what='видео за третье место')
    need((await g.st())['cap'] == 2 and (await g.st())['ad']['on'], 'место открылось раньше, чем видео досмотрено')
    await g.until('__tiles.state().cap===3&&!__tiles.ad().on', what='третье место после видео'); need(await rew() == 1, 'видео за место вызвано не один раз')
    # подсказка: первая бесплатно, вторая за видео
    await g.click('#g-frame [data-act="hint"]'); await g.wait(400); need(await rew() == 1 and (await g.st())['card'] is None and await g.ev('__tiles.cur().h') == 1, 'первая подсказка расклада не бесплатна')
    need(await g.ev("!!document.querySelector('#g-frame [data-act=\"hint\"] path.bdg-t')"), 'на кнопке подсказки нет значка видео')
    await g.click('#g-frame [data-act="hint"]'); await g.until("__tiles.card()==='askHint'", what='карточка подсказки за видео')
    t = await g.ev(CARD); need('за видео' in t and 'рекламный ролик' in t, 'на карточке подсказки не сказано про видео: ' + t); bad = await g.ev(FIT); need(not bad, f'карточка «подсказка за видео»: {bad}')
    await g.click('#g-card [data-act="hintDo"]'); await g.until("__tiles.cur().h===2&&!__tiles.ad().on", what='подсказка после видео'); need(await rew() == 2, 'видео за подсказку вызвано не один раз')
    # перемешивание: первое бесплатно, второе за видео
    await g.click('#g-frame [data-act="shuffle"]'); await g.until('__tiles.state().shuffles===1', what='первое перемешивание'); need(await rew() == 2, 'первое перемешивание расклада не бесплатно')
    await g.wait(500); await g.click('#g-frame [data-act="shuffle"]'); await g.until("__tiles.card()==='askShuffle'", what='карточка перемешивания за видео')
    t = await g.ev(CARD); need('за видео' in t and 'рекламный ролик' in t, 'на карточке перемешивания не сказано про видео: ' + t)
    await g.click('#g-card [data-act="shuffleDo"]'); await g.until('__tiles.state().shuffles===2&&!__tiles.ad().on', what='перемешивание после видео'); need(await rew() == 3, 'видео за перемешивание вызвано не один раз')
    # отмена хода бесплатна всегда
    await g.click('#g-frame [data-act="undo"]'); await g.wait(400); need(await rew() == 3, 'отмена хода потребовала видео')
    ev = [e for e in json.loads(await g.ls('uzorello-funnel')) if e['e'] == 'ad_rewarded']; need([(e['place'], e['outcome']) for e in ev] == [('slot', 'rewarded'), ('hint', 'rewarded'), ('shuffle', 'rewarded')], f'воронка видео: {ev}')
    g.clean(BASE['ya']); await g.c.close()
    # видео закрыто раньше времени: помощи нет
    g = await opened(b, 'ya', q='?level=3', ls=LEARN, mock={'mock-sdk': {'ads': 'skip'}}); await ready(g)
    await g.click('#g-frame [data-act="more"]'); await g.until("__tiles.card()==='askMore'"); await g.click('#g-card [data-act="moreDo"]'); await g.until("__mock.log.includes('adv.rew')&&!__tiles.ad().on&&!document.getElementById('mock-ad')", what='конец показа')
    await g.wait(300); need((await g.st())['cap'] == 2 and 'не досмотрено' in await g.ev(TIP), f'видео закрыто раньше времени, а место открыто или нет сообщения: {await g.ev(TIP)}'); await g.c.close()
    # площадка молчит: игрок видит строку ожидания, по истечении срока помощь выдаётся бесплатно
    g = await opened(b, 'ya', q='?level=3', ls=LEARN, mock={'mock-sdk': {'ads': 'silent'}}); await ready(g); await g.ev('__tiles.pf.patience.rew=2400')
    await g.click('#g-frame [data-act="more"]'); await g.until("__tiles.card()==='askMore'"); await g.click('#g-card [data-act="moreDo"]')
    await g.until("!!document.getElementById('wait')", ms=3000, what='строка ожидания видео'); need((await g.st())['cap'] == 2 and 'загрузка' in await g.ev("document.getElementById('live').textContent"), 'пока площадка молчит, место уже открыто или диктору ничего не сказано')
    await g.until('__tiles.state().cap===3&&!__tiles.ad().on', ms=6000, what='место после молчания площадки'); need(not await g.ev("!!document.getElementById('wait')"), 'строка ожидания осталась на экране'); await g.c.close()
    # бесплатная подсказка — одна на расклад: «Начать заново» её не возвращает, перезагрузка тоже; после победы в новом раскладе она снова есть
    g = await opened(b, 'ya', q='?level=3', ls=LEARN); await ready(g)
    await g.click('#g-frame [data-act="hint"]'); await g.wait(400); need(await g.ev("__tiles.needAd('hint')") and not await g.ev("__tiles.needAd('shuffle')"), 'после бесплатной подсказки следующая не за видео')
    await g.until("document.querySelector('#g-frame [data-act=\"menu\"]').getBoundingClientRect().width>0", ms=15000, what='кнопка паузы в шапке')
    id0 = await g.ev('__tiles.cur().id'); await g.click('#g-frame [data-act="menu"]'); await g.until("__tiles.card()==='menu'"); await g.click('#g-card [data-act="restart"]'); await g.wait(900)
    if (await g.st())['card']: await g.click('#g-card [data-act="restart"]')     # ходы были — игра переспрашивает
    await g.until(f"!__tiles.card()&&__tiles.cur().id!=={json.dumps(id0)}&&!__tiles.cur().h", what='расклад заново'); need(await g.ev("__tiles.needAd('hint')") and not await g.ev("__tiles.needAd('shuffle')"), '«Начать заново» вернуло бесплатную подсказку')
    await g.p.reload(); await ready(g); need(await g.ev("__tiles.needAd('hint')"), 'перезагрузка вернула бесплатную подсказку')
    await g.quick(); await g.won(); await g.next(); await g.until('__tiles.level()===4&&!__tiles.card()', what='№4'); need(not await g.ev("__tiles.needAd('hint')"), 'в новом раскладе бесплатной подсказки нет'); await g.c.close()
    # площадке нечего показать: помощь выдаётся бесплатно
    g = await opened(b, 'ya', q='?level=3', ls=LEARN, mock={'mock-sdk': {'ads': 'fail'}}); await ready(g)
    await g.click('#g-frame [data-act="more"]'); await g.until("__tiles.card()==='askMore'"); await g.click('#g-card [data-act="moreDo"]'); await g.until('__tiles.state().cap===3&&!__tiles.ad().on', what='место без видео')
    need('бесплатно' in await g.ev(TIP), 'нет сообщения о бесплатной помощи: ' + await g.ev(TIP)); await g.c.close()
    # №2: вся помощь бесплатна
    g = await opened(b, 'ya', q='?level=2', ls=LEARN); await ready(g)
    await g.click('#g-frame [data-act="more"]'); await g.until('__tiles.state().cap===3', what='третье место на №2')
    for _ in range(2): await g.click('#g-frame [data-act="hint"]'); await g.wait(350)
    need(await g.ev("__mock.log.filter(x=>x==='adv.rew').length") == 0 and await g.ev('__tiles.cur().h') == 2, 'на №2 помощь потребовала видео'); await g.c.close()
    # самое первое открытие третьего места в игре бесплатно и на №3
    g = await opened(b, 'ya', q='?level=3', ls=LEARN.replace('slot1:1,', '')); await ready(g)
    await g.click('#g-frame [data-act="more"]'); await g.until('__tiles.state().cap===3', what='первое в игре третье место')
    need(await g.ev("__mock.log.filter(x=>x==='adv.rew').length") == 0 and (await g.ls('tiles-learn')).find('slot1') > 0, 'первое открытие места потребовало видео'); await g.c.close()

# ---------- облачная запись ----------
async def s_cloud(b):
    g = await opened(b, 'ya'); await ready(g)
    need('getPlayer:noscopes' in await g.ev('__mock.log'), 'игрок запрошен не как getPlayer({ scopes: false })')
    await g.quick(); await g.won(); await g.until("(__mock.cloud()||{}).d&&__mock.cloud().d.pr.best['1']", what='победа в облаке')
    need('setData:flush' in await g.ev('__mock.log'), 'запись в облако ушла без немедленной отправки')
    # другое устройство: местной записи нет, облако есть
    await g.ev("for(const k of Object.keys(localStorage))if(!k.startsWith('mock-'))localStorage.removeItem(k)"); await g.p.reload(); await ready(g); await g.wait(300)
    p = json.loads(await g.ls('tiles-progress')); need('1' in p['best'] and p['next'] == 2, f'прогресс из облака не восстановлен: {p.get("best")}'); await g.c.close()
    # облако ответило позже запуска: пустой профиль один раз перезапускается и открывает прогресс
    g = await opened(b, 'ya'); await ready(g); await g.quick(); await g.won(); await g.until("(__mock.cloud()||{}).d&&__mock.cloud().d.pr.best['1']"); rec = await g.ev('JSON.stringify(__mock.cloud())'); await g.c.close()
    g = await opened(b, 'ya', mock={'mock-sdk': {'cloud': 'slow'}, 'mock-cloud': json.loads(rec)}); await g.until("typeof __tiles==='object'&&__tiles.state()")
    need(json.loads(await g.ls('tiles-progress') or '{"best":{}}')['best'] == {}, 'до ответа облака профиль уже не пустой')
    await g.until("(()=>{try{return !!JSON.parse(localStorage.getItem('tiles-progress')).best['1']}catch(e){return false}})()", ms=12000, what='прогресс из опоздавшего облака')
    need(not g.errs, 'ошибка в игре: ' + ' | '.join(g.errs[:2])); await g.c.close()
    # в облаке запись более новой игры: в облако ничего не пишется
    g = await opened(b, 'ya', mock={'mock-cloud': {'v': 99, 'ts': 1, 'd': {}}}); await ready(g); await g.quick(); await g.won(); await g.wait(1200)
    need(await g.ev('__mock.writes.length') == 0 and (await g.ev('__mock.cloud()'))['v'] == 99, 'запись более новой игры в облаке затёрта'); await g.c.close()
    # второе устройство игрока: разобраны №1 и №2, запись в облаке
    g2 = await opened(b, 'ya'); await ready(g2)
    for n in (1, 2): await g2.quick(); await g2.won(); await g2.next(); await g2.until(f'__tiles.level()==={n + 1}&&!__tiles.card()', what=f'второе устройство, №{n + 1}')
    await g2.until("(__mock.cloud()||{}).d&&__mock.cloud().d.pr.best['2']", what='второе устройство в облаке'); rec2 = await g2.ev('JSON.stringify(__mock.cloud())'); await g2.c.close()
    rich = lambda c: bool(c) and '2' in c['d']['pr']['best'] and c['d']['pr']['next'] == 3
    # вкладку скрыли сразу после записи: свежий ход уходит в облако немедленно, без паузы между записями; уход со страницы второй записи не даёт
    g = await opened(b, 'ya'); await ready(g); await g.quick(); await g.won(); await g.until("(__mock.cloud()||{}).d&&__mock.cloud().d.pr.best['1']"); await g.next(); await g.until('__tiles.level()===2&&!__tiles.card()', what='№2')
    m = (await g.ev('PURE.solve(__tiles.state(),20000).moves'))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(500); n0 = await g.ev('__mock.writes.length'); r0 = await g.ev("__mock.log.filter(x=>x==='getData').length")
    # запись должна уйти в том же такте, что и событие: страницу могут закрыть сразу после него
    now = await g.ev("(()=>{Object.defineProperty(document,'hidden',{get:()=>true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));return __mock.writes.length})()"); await g.wait(400); n1 = await g.ev('__mock.writes.length'); c = await g.ev('__mock.cloud()')
    need(now == n0 + 1 and n1 == n0 + 1 and await g.ev("__mock.log.filter(x=>x==='getData').length") == r0 and c['d']['main'] and len(c['d']['main']['moves']) == 1, f'скрытие вкладки: запись не ушла сразу (было {n0}, в том же такте {now}, стало {n1}) или в ней нет хода')
    await g.ev("dispatchEvent(new Event('pagehide'))"); await g.wait(400); need(await g.ev('__mock.writes.length') == n1, 'уход со страницы дал вторую запись подряд'); await g.ev("Object.defineProperty(document,'hidden',{get:()=>false,configurable:true});document.dispatchEvent(new Event('visibilitychange'))")
    # другое устройство записало в облако больше, здесь ходов не было: скрытие вкладки и уход со страницы ничего не пишут — чужой прогресс цел
    await g.wait(300); await g.ev(f"localStorage.setItem('mock-cloud',{json.dumps(rec2)})")
    await g.ev("Object.defineProperty(document,'hidden',{get:()=>true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))"); await g.wait(500); need(rich(await g.ev('__mock.cloud()')) and await g.ev('__mock.writes.length') == n1, 'скрытие вкладки без ходов затёрло прогресс другого устройства')
    await g.ev("dispatchEvent(new Event('pagehide'))"); await g.wait(500); need(rich(await g.ev('__mock.cloud()')), 'уход со страницы без ходов затёр прогресс другого устройства')
    # возврат во вкладку: облако перечитывается сразу; после хода и нового скрытия в облаке остаётся прогресс обоих устройств
    await g.ev('__tiles.pf.patience.back=0'); r0 = await g.ev("__mock.log.filter(x=>x==='getData').length"); await g.ev("Object.defineProperty(document,'hidden',{get:()=>false,configurable:true});document.dispatchEvent(new Event('visibilitychange'))")
    await g.until(f"__mock.log.filter(x=>x==='getData').length>{r0}", what='чтение облака при возврате во вкладку'); await g.wait(300)
    m = (await g.ev('PURE.solve(__tiles.state(),20000).moves'))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(300)
    await g.ev("Object.defineProperty(document,'hidden',{get:()=>true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))"); await g.until(f'__mock.writes.length>{n1}', ms=4000, what='запись при скрытии после хода'); c = await g.ev('__mock.cloud()')
    # начатая партия в записи — та, что дальше по номеру (у второго устройства №3): слияние берёт лучшее
    need(rich(c) and c['d']['main'], f'после хода и скрытия в облаке нет прогресса обоих устройств: {list(c["d"]["pr"]["best"])}'); await g.ev("Object.defineProperty(document,'hidden',{get:()=>false,configurable:true});document.dispatchEvent(new Event('visibilitychange'))")
    need(not g.errs, 'ошибка в игре: ' + ' | '.join(g.errs[:2])); await g.c.close()
    # третье устройство: разобран №1, идёт №2. Другое устройство тем временем записало победы №1–3 (начатой партии у него нет).
    # Ход и сразу скрытие вкладки: облако давно не читалось — сначала чтение, потом запись, и она не беднее облака
    rec3 = json.loads(rec2); rec3['d']['pr']['best']['3'] = rec3['d']['pr']['best']['2']; rec3['d']['pr']['next'] = 4; rec3['d'].pop('main', None)
    g = await opened(b, 'ya'); await ready(g); await g.quick(); await g.won(); await g.until("(__mock.cloud()||{}).d&&__mock.cloud().d.pr.best['1']"); await g.next(); await g.until('__tiles.level()===2&&!__tiles.card()', what='№2')
    await g.ev(f"localStorage.setItem('mock-cloud',{json.dumps(json.dumps(rec3))})"); await g.ev('__tiles.pf.patience.hide=0'); n3 = await g.ev('__mock.writes.length'); r3 = await g.ev("__mock.log.filter(x=>x==='getData').length")
    m = (await g.ev('PURE.solve(__tiles.state(),20000).moves'))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.ev("Object.defineProperty(document,'hidden',{get:()=>true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))")
    await g.until(f'__mock.writes.length>{n3}', ms=4000, what='срочная запись после чтения'); c = await g.ev('__mock.cloud()')
    need(await g.ev("__mock.log.filter(x=>x==='getData').length") == r3 + 1 and '3' in c['d']['pr']['best'] and c['d']['pr']['next'] == 4, f'срочная запись ушла без чтения облака или беднее его: {list(c["d"]["pr"]["best"])}'); await g.ev("Object.defineProperty(document,'hidden',{get:()=>false,configurable:true});document.dispatchEvent(new Event('visibilitychange'))")
    # чтение облака зависло: запись ждёт его не дольше срока и уходит
    await g.ev('__tiles.pf.patience.fresh=0'); await g.ev('__tiles.pf.patience.read=1200'); await g.ev('__tiles.pf.patience.back=600000'); await g.wait(5200); await g.ev('__mock.hang=1'); n4 = await g.ev('__mock.writes.length')
    m = (await g.ev('PURE.solve(__tiles.state(),20000).moves'))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a']))
    await g.until(f'__mock.writes.length>{n4}', ms=16000, what='запись после зависшего чтения'); need(await g.ev('__mock.hang') == 0, 'чтение облака не запрашивалось')
    # и следующая запись идёт как обычно
    n5 = await g.ev('__mock.writes.length'); await g.quick(); await g.won(); await g.until(f'__mock.writes.length>{n5}', ms=16000, what='запись после победы')
    need(not g.errs, 'ошибка в игре: ' + ' | '.join(g.errs[:2])); await g.c.close()
    # покупка «без рекламы» из облака приходит на новое устройство
    g = await opened(b, 'ya', mock={'mock-cloud': dict(json.loads(rec), noAds=1)}); await ready(g); need(await g.ev('__tiles.noAds()'), 'покупка из облачной записи не принята'); await g.c.close()

# ---------- пауза площадки ----------
async def s_pause(b):
    g = await opened(b, 'ya'); await ready(g); await g.wait(700); need(await g.ev('__mock.playing') is True, 'расклад на столе, а площадке не сообщено, что партия идёт')
    await g.ev('__mock.pause(true)'); await g.wait(100); s = await g.st(); need(s['ad']['soft'] and s['ad']['hushed'] and await g.ev('__mock.playing') is False, f'пауза площадки не принята: {s}')
    await g.ev('__mock.pause(false)'); await g.wait(100); s = await g.st(); need(not s['ad']['soft'] and not s['ad']['hushed'] and await g.ev('__mock.playing') is True, f'игра не продолжилась после паузы площадки: {s}')
    # карточка и экран — тоже не партия
    await g.click('#g-frame [data-act="menu"]'); await g.until("__tiles.card()==='menu'"); await g.wait(700); need(await g.ev('__mock.playing') is False, 'пауза открыта, а площадке сообщено, что партия идёт')
    need(not g.errs, 'ошибка в игре: ' + ' | '.join(g.errs[:2])); await g.c.close()
    # площадка ответила позже, чем игра ждёт: игра уже идёт, язык площадки принимается на ходу
    g = await opened(b, 'ya', mock={'mock-sdk': {'init': 'late', 'lang': 'en'}}, locale='ru-RU'); await g.until("typeof __tiles==='object'&&__tiles.state()", ms=6000, what='игра без ответа площадки')
    need(not await g.ev('__tiles.pf.on') and await g.ev('document.documentElement.lang') == 'ru', 'до ответа площадки игра не на языке браузера')
    await g.until("__tiles.pf.on&&document.documentElement.lang==='en'", ms=9000, what='поздний ответ площадки'); need('ready' in await g.ev('__mock.log'), 'поздней площадке не сообщено о готовности')
    need(not g.errs, 'ошибка в игре: ' + ' | '.join(g.errs[:2])); await g.c.close()

# ---------- сборка для VK с макетом VK Bridge ----------
async def s_vk(b):
    g = await opened(b, 'vk', q='?vk_language=en&level=3', ls=LEARN, locale='ru-RU'); await ready(g)
    need(await g.ev('document.documentElement.lang') == 'en', 'язык из адреса запуска VK не принят'); bad = await g.ev(FIT); need(not bad, f'VK, №3: {bad}')
    await g.click('#g-frame [data-act="more"]'); await g.until("__tiles.card()==='askMore'"); await g.click('#g-card [data-act="moreDo"]')
    await g.until('__tiles.state().cap===3&&!__tiles.ad().on', what='третье место после видео VK'); need('VKWebAppShowNativeAds:reward' in await g.ev('__mockVk.log'), 'видео VK не вызвано')
    await g.quick(); await g.won(); await g.until("Object.keys(__mockVk.store()).some(k=>/^uz_[ab]$/.test(k))", ms=12000, what='запись в хранилище VK')
    await g.ev("for(const k of Object.keys(localStorage))if(!k.startsWith('mock-'))localStorage.removeItem(k)"); await g.p.goto(BASE['vk'] + '?vk_language=ru'); await ready(g); await g.wait(300)
    p = json.loads(await g.ls('tiles-progress')); need('3' in p['best'], f'прогресс из хранилища VK не восстановлен: {p.get("best")}')
    need(await g.ev('document.documentElement.lang') == 'ru', 'русский из адреса запуска VK не принят')
    # свернули и вернули приложение VK
    await g.ev("__tiles.closeScreen&&__tiles.scr()&&__tiles.closeScreen(true)"); await g.ev('__mockVk.hide()'); await g.wait(100); need((await g.st())['ad']['soft'], 'сворачивание VK не поставило паузу')
    await g.ev('__mockVk.restore()'); await g.wait(100); need(not (await g.st())['ad']['soft'], 'возврат в VK не снял паузу')
    g.clean(BASE['vk']); await g.c.close()

# ---------- архивные сборки: только свои запросы, ни одной ошибки ----------
# в архивной сборке служебных ручек нет: №1 разбирается по подписям плиток (на №1 тупиков нет)
GREEDY = """(()=>{const l=[...document.querySelectorAll('#g-board .tile[data-id], #g-shelf .tile[data-id]')].filter(e=>/, (светлая|light|на полке|on the shelf)$/.test(e.getAttribute('aria-label')||'')),m={};
 for(const e of l){const k=(e.getAttribute('aria-label')||'').split(',')[0];if(m[k])return [m[k].dataset.id,e.dataset.id];m[k]=e}return null})()"""
async def greedy(g):
    for _ in range(40):
        if await g.ev("!!document.querySelector('#g-card [data-act=\"next\"]')"): return
        q = await g.ev(GREEDY); need(q, 'на №1 не осталось пары светлых плиток')
        for i in q: await g.click(f'.tile[data-id="{i}"]')
        await g.wait(650)
    raise Fail('№1 не разобран')
async def s_net(b):
    mock = open(os.path.join(ROOT, 'tools', 'mock-sdk.js'), encoding='utf-8').read()
    for w, h in SIZES:
        c = await b.new_context(viewport={'width': w, 'height': h}); await c.route('**/sdk.js', lambda r: r.fulfill(status=200, content_type='text/javascript; charset=utf-8', body=mock))
        p = await c.new_page(); g = G(p, c)
        p.on('pageerror', lambda e: g.errs.append(str(e)[:300])); p.on('console', lambda m: g.errs.append('console: ' + m.text[:300]) if m.type in ('error', 'warning') else None)
        p.on('request', lambda r: g.urls.append(r.url)); p.on('requestfailed', lambda r: g.bad.append(r.url)); p.on('response', lambda r: g.bad.append(f'{r.status} {r.url}') if r.status >= 400 else None)
        await p.goto(BASE['yar']); await g.wait(900)
        need(await g.ev("typeof __tiles") == 'undefined', 'в архивной сборке остались служебные ручки'); need('ready' in await g.ev('__mock.log'), 'архивная сборка не сообщила площадке о готовности')
        bad = await g.ev(FIT); need(not bad, f'архивная сборка, {w}×{h}: {bad}')
        await greedy(g); await g.wait(1500)
        need(any('/ws/' in u for u in g.urls), 'иллюстрации мастерской не запрошены к карточке победы'); need((await g.ev('__mock.cloud()') or {}).get('v') == 1, 'победа не ушла в облако')
        g.clean(BASE['yar']); await c.close()
    # сборка для VK, открытая вне VK: площадки нет, игра идёт сама; запросов мимо своего адреса нет
    g = await opened(b, 'vkr'); await g.wait(600); need(await g.ev("typeof __tiles") == 'undefined', 'в архивной сборке VK остались служебные ручки')
    await greedy(g); await g.wait(1200); g.clean(BASE['vkr']); await g.c.close()

# ---------- страница для сети: слоя площадки в ней нет, игра идёт как раньше ----------
async def s_web(b):
    g = await opened(b, 'web', locale='ru-RU'); await g.wait(500)
    need(await g.ev("typeof __tiles") == 'undefined' and await g.ev('PF.on') is False, 'страница для сети собрана не так')
    await greedy(g); await g.wait(800); need(not g.errs and not [x for x in g.bad if 'build-check' not in x], f'страница для сети: {g.errs[:2]} {g.bad[:2]}'); await g.c.close()

# ---------- воронка событий ----------
async def s_funnel(b):
    g = await opened(b, 'src', q='?analytics=1', locale='ru-RU'); await g.until("typeof __tiles==='object'&&__tiles.state()")
    await g.solve(); await g.won()
    ev = json.loads(await g.ls('uzorello-funnel')); names = [e['e'] for e in ev]; need(names[:2] == ['game_start', 'level_start'] and 'level_win' in names, f'воронка: {names}')
    w = [e for e in ev if e['e'] == 'level_win'][0]; need(w['n'] == 1 and w['stars'] == 3 and w['hints'] == 0 and w['shuffles'] == 0 and w['shelf_used'] is False and w['sec'] >= 0, f'победа в воронке: {w}')
    d = json.loads(await g.ev('uzorelloFunnel()')); need([x['e'] for x in d['events']] == names and d['platform'] == 'web' and d['lang'] == 'ru' and d['v'] == 1, f'выгрузка воронки: {str(d)[:200]}')
    await g.next(); await g.until('__tiles.level()===2&&!__tiles.card()'); await g.settings(); need(await g.ev("!!document.querySelector('#scr [data-scr=\"copyFun\"]')"), 'в настройках нет кнопки «Скопировать аналитику»')
    need(not [u for u in g.urls if not u.startswith(BASE['src'])], 'без номера счётчика игра сходила в сеть'); need(not g.errs, 'ошибка в игре: ' + ' | '.join(g.errs[:2])); await g.c.close()
    g = await opened(b, 'src', locale='ru-RU'); await g.settings(); need(not await g.ev("!!document.querySelector('#scr [data-scr=\"copyFun\"]')") and await g.ev("typeof window.uzorelloFunnel") == 'undefined', 'выгрузка воронки видна без ?analytics=1'); await g.c.close()

def build():
    run = lambda *a: subprocess.run(a, cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
    run('node', 'tools/build-yandex.mjs', '--dev'); run('node', 'tools/build-vk.mjs', '--dev')
    # страница для сети — как её готовит выкладка, но из файла на диске
    run('node', '--input-type=module', '-e', "import {readFileSync,writeFileSync,mkdirSync,cpSync,rmSync} from 'node:fs';import {stampPage} from './tools/stamp.mjs';rmSync('dist/web-check',{recursive:true,force:true});mkdirSync('dist/web-check',{recursive:true});"
        "writeFileSync('dist/web-check/index.html',stampPage(readFileSync('index.html','utf8'),{sha:'check',stamp:'2027-01-01T00:00:00Z',url:'http://localhost/',title:'Узорелло — найди пару',text:'Проверка'}));cpSync('ws','dist/web-check/ws',{recursive:true});cpSync('tools/share/icon-192.png','dist/web-check/icon-192.png');cpSync('tools/share/icon-180.png','dist/web-check/icon-180.png')")
async def main():
    build()
    env = {k: v for k, v in os.environ.items() if k != 'PORT'}
    servers = [subprocess.Popen(['node', 'tools/serve.mjs', d, str(p)], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) for d, p in SITES.values()]
    await asyncio.sleep(1.2)
    names = [k[2:] for k in globals() if k.startswith('s_')]; todo = [n for n in names if not ONLY or n in ONLY]; bad = 0; gate = asyncio.Semaphore(4)
    try:
        async with async_playwright() as pw:
            b = await launch(pw, 'chromium')
            async def one(n):
                nonlocal bad
                async with gate:
                    t0 = time.time()
                    try: await asyncio.wait_for(globals()['s_' + n](b), 420); why = ''
                    except Fail as x: why = str(x)
                    except Exception as x: why = type(x).__name__ + ' ' + str(x)[:300]
                    bad += bool(why); print(('НЕТ ' if why else 'ок  ') + n + (' — ' + why[:600] if why else f' · {time.time() - t0:.0f} с'), flush=True)
            await asyncio.gather(*[one(n) for n in todo]); await b.close()
    finally:
        for s in servers: s.terminate()
    print(f'сценариев {len(todo)}, не прошло {bad}'); sys.exit(1 if bad else 0)
asyncio.run(main())
