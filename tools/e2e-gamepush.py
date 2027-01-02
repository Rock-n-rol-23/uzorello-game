# -*- coding: utf-8 -*-
"""Проверка сборки для GamePush в браузере: motion-python tools/e2e-gamepush.py [--port 8811] [--only sizes,inter,rew,noad,pause,langs,cloud,release]

Собирает dist/gamepush (с проверочными идентификаторами) и dist/gamepush-dev (с макетом SDK), открывает игру во вложенной рамке
с другого адреса, как на площадке (https://developer.chrome.com/blog/local-network-access : страница-хозяин тоже отдаётся местным сервером),
и проверяет: запуск и язык, паузу и звук, показ между раскладами, видео за помощь и отказ рекламы, облачную запись, заблокированный SDK,
мышь на 1920×1080 и 1440×900, касания и поворот на 1024×768, 375×667 и 414×896. Снимки ложатся в dist/check-gamepush/.
Код возврата 1, если что-то не сошлось. GamePush: https://docs.gamepush.com/tutorials/game-testing-checklist/"""
import asyncio, json, os, subprocess, sys, time
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from quiet import launch

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'dist', 'check-gamepush')
PORT = int(sys.argv[sys.argv.index('--port') + 1]) if '--port' in sys.argv else 8811
INNER, OUTER = f'http://127.0.0.1:{PORT}', f'http://localhost:{PORT}'
DEV, REL = INNER + '/dist/gamepush-dev/index.html', INNER + '/dist/gamepush/index.html'
HOST = OUTER + '/dist/check-gamepush/host.html'
MIRRORS = ['https://gs.eponesh.com/sdk/game-score.js', 'https://s3.gamepush.com/files/gs/sdk/game-score.js',
           'https://s3-eu.gamepush.com/sdk/game-score.js', 'https://gamepush.com/sdk/game-score.js']
ID, TOKEN = '12345', 'TestPublicToken0123456789'
MOCK = open(os.path.join(ROOT, 'tools', 'mock-gamepush.js'), encoding='utf-8').read()
SIZES = [(1920, 1080, False), (1440, 900, False), (1024, 768, True), (375, 667, True), (414, 896, True)]
TITLE = {'ru': 'Узорелло — найди пару', 'en': 'Uzorello: Tile Pairs'}
LEARN = {'tiles-learn': json.dumps({'first': 1, 'idle': 1, 'other': 1, 'top': 1, 'side': 1, 'level': 9, 'askMore': 1, 'askShuffle': 1, 'slot1': 1, 'series': 1, 'put': 1, 'back': 1, 'selfPick': 'x', 'shelf2': 1})}
PT = '''sel=>{const e=document.querySelector(sel);if(!e)return null;const f=e.querySelector('.t-face')||e,r=f.getBoundingClientRect();
 for(const fy of [.5,.8,.2,.92,.08,.65,.35])for(const fx of [.5,.85,.15,.94,.06,.7,.3]){const x=r.left+r.width*fx,y=r.top+r.height*fy,h=document.elementFromPoint(x,y);if(h&&e.contains(h))return [x,y]}return null}'''
CLOCK = '''(()=>{const R=Date,off=()=>+(window.name||0);class D extends R{constructor(...a){a.length?super(...a):super(R.now()+off())}static now(){return R.now()+off()}}window.Date=D})();'''
FIT = """(()=>{const W=innerWidth,H=innerHeight,d=document.documentElement,bad=[];
 if(d.scrollWidth>W+1||d.scrollHeight>H+1)bad.push('страница шире или выше окна: '+d.scrollWidth+'×'+d.scrollHeight);
 for(const e of document.querySelectorAll('#g-frame [data-act], #g-board .tile, #g-shelf .tile, #g-tip text, #g-card [data-act], #g-card text')){const r=e.getBoundingClientRect();if(!r.width)continue;
  if(r.left<-1||r.top<-1||r.right>W+1||r.bottom>H+1)bad.push((e.getAttribute('data-act')||e.getAttribute('class')||e.tagName)+' за краем окна: '+[r.left,r.top,r.right,r.bottom].map(Math.round))}
 return bad.slice(0,4)})()"""
FIT_SCR = """(()=>{const S=document.getElementById('scr'),W=innerWidth,bad=[];if(S.scrollWidth>S.clientWidth+1)bad.push('экран шире окна: '+S.scrollWidth+'>'+S.clientWidth);
 for(const e of S.querySelectorAll('button')){const r=e.getBoundingClientRect();if(r.left<-1||r.right>W+1)bad.push('кнопка за краем: '+e.textContent.trim().slice(0,30))}return bad.slice(0,4)})()"""
TIP = "[...document.querySelectorAll('#g-tip text')].map(e=>e.textContent).join(' ').replace(/\\s+/g,' ').trim()"
CARD = "[...document.querySelectorAll('#g-card text')].map(e=>e.textContent).join(' ').replace(/\\s+/g,' ').trim()"
LINKS = "[...document.querySelectorAll('a[href]')].map(a=>a.getAttribute('href')).filter(h=>/^(https?:)?\\/\\//.test(h))"
SHOWS = "__mock.log.filter(x=>x.startsWith('show:'))"
KNOWN = '<rect> attribute'
fails, known = [], set()

def check(ok, what):
    if not ok: fails.append(what); print('   НЕ СОШЛОСЬ:', what, flush=True)

class Game:
    def __init__(self, b, size=(375, 667), touch=False, url=DEV, q='', store=None, mock=None, blocked=False, locale='en-US'):
        self.b, self.size, self.touch, self.url, self.q, self.blocked, self.locale = b, size, touch, url, q, blocked, locale
        self.store = dict(store or {})
        if mock: self.store['mock-gamepush'] = json.dumps(mock)
        self.errs, self.reqs = [], []

    async def open(self, home=False):
        w, h = self.size
        self.ctx = await self.b.new_context(viewport={'width': w, 'height': h}, has_touch=self.touch, is_mobile=self.touch, locale=self.locale)
        p = self.p = await self.ctx.new_page()
        p.on('console', lambda m: self.errs.append('console: ' + m.text) if m.type == 'error' and not self.blocked else None)
        p.on('pageerror', lambda x: self.errs.append('pageerror: ' + str(x)))
        async def route(r):
            u = r.request.url
            if u.startswith(HOST): return await r.continue_()
            if u.split('?')[0] in MIRRORS:
                self.reqs.append(r.request.method + ' ' + u)
                if self.blocked: return await r.abort()
                head = {'access-control-allow-origin': '*'}
                if r.request.method == 'HEAD': return await r.fulfill(status=200, headers=head)
                return await r.fulfill(content_type='text/javascript', headers=head, body=MOCK)
            if not u.startswith(INNER + '/'):
                self.errs.append('чужой запрос: ' + u); return await r.abort()
            if any(x in u for x in ('offers.json', 'rate.js', 'collect', 'build-check', 'metrika')): self.errs.append('лишний запрос: ' + u)
            await r.continue_()
        await p.route('**/*', route)
        await p.add_init_script('if(window.top!==window.self){' + CLOCK + '(s=>{try{for(const k in s)if(localStorage.getItem(k)===null)localStorage.setItem(k,s[k]);}catch(e){}})(' + json.dumps(self.store) + ')}')
        t = time.time()
        await p.goto(HOST + '?' + ('dev' if self.url == DEV else 'rel') + (('&' + self.q) if self.q else ''))
        for _ in range(200):
            self.f = next((f for f in p.frames if f.url.startswith(INNER)), None)
            if self.f: break
            await p.wait_for_timeout(50)
        if not self.f: raise RuntimeError('рамка с игрой не открылась')
        if self.url == DEV: await self.until("typeof __tiles==='object'&&__tiles.state()", 15000)
        else: await self.f.wait_for_selector('#g-board .tile', timeout=15000)
        self.took = time.time() - t
        if not home and await self.ev("!!document.querySelector('#scr [data-scr=\"play\"]')"): await self.play()
        return self

    async def ev(self, js): return await self.f.evaluate(js)
    async def wait(self, ms): await self.p.wait_for_timeout(ms)
    async def until(self, js, ms=8000, what=''):
        try: await self.f.wait_for_function(js, timeout=ms)
        except Exception: raise RuntimeError(f'{self.size[0]}x{self.size[1]}: не дождались: {what or js[:90]}')
    async def st(self): return json.loads(await self.ev("JSON.stringify({n:__tiles.state().gone.filter(x=>!x).length,cap:__tiles.state().cap,card:__tiles.card(),lvl:__tiles.level(),scr:__tiles.scr(),ad:__tiles.ad()})"))
    async def hit(self, x, y):
        if self.touch: await self.p.touchscreen.tap(x, y)
        else: await self.p.mouse.click(x, y)
    async def click(self, sel):
        if sel.startswith('#g-card'): await self.wait(380)
        q = await self.ev(f'({PT})({json.dumps(sel)})')
        if not q: raise RuntimeError(f'не нажать {sel}: на экране {await self.st() if self.url == DEV else ""}')
        await self.hit(*q)
    async def tap(self, a):
        await self.wait(380); sel = '#scr [data-scr="%s"]' % a
        q = await self.ev(f"(sel=>{{const e=document.querySelector(sel);if(!e)return null;e.scrollIntoView({{block:'center'}});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}})({json.dumps(sel)})")
        if not q: raise RuntimeError('на экране нет ' + sel)
        await self.hit(*q)
    async def play(self):
        await self.tap('play')
        await self.until("!document.querySelector('#scr [data-scr=\"play\"]')", what='поле после мастерской')
    async def locks(self, what):
        await self.until("__tiles.level()===4&&__tiles.card()==='fxLock'", what='карточка о замках на №4')
        check(await self.ev("document.querySelectorAll('#g-card .fx-demo .tile').length") == 4, what + ': карточка о замках без картинки')
        await self.fits(what + ' карточка о замках'); await self.click('#g-card [data-act="close"]')
        await self.until('!__tiles.card()', what='№4 после карточки о замках')
    async def move(self):
        m = next(m for m in await self.ev('PURE.solve(__tiles.state(),20000).moves') if m['t'] == 'pair')
        n = (await self.st())['n']
        for i in (m['a'], m['b']): await self.click(f'.tile[data-id="{i}"]'); await self.wait(120)
        await self.until(f'__tiles.state().gone.filter(x=>!x).length==={n - 2}', 3000, 'пара не ушла')
    async def quick(self):
        if not await self.ev('__tiles.play(PURE.solve(__tiles.state(),200000).moves)'): raise RuntimeError('решатель не разобрал расклад')
        await self.until("__tiles.card()==='done'", what='карточка победы')
    async def settings(self):
        await self.until("document.querySelector('#g-frame [data-act=\"menu\"]').getBoundingClientRect().width>0", 15000, 'кнопка паузы')
        await self.click('#g-frame [data-act="menu"]'); await self.until("__tiles.card()==='menu'", what='пауза')
        await self.click('#g-card [data-act="settings"]'); await self.until("__tiles.scr()==='settings'", what='настройки'); await self.wait(380)
    async def shot(self, name):
        os.makedirs(OUT, exist_ok=True); await self.p.screenshot(path=os.path.join(OUT, name + '.png'))
    async def fits(self, what, scr=False):
        w, h = self.p.viewport_size['width'], self.p.viewport_size['height']
        m = await self.ev('[innerWidth,innerHeight]')
        check(m == [w, h], f'{what}: рамка {m} вместо {w}x{h}')
        bad = await self.ev(FIT_SCR if scr else FIT)
        check(not bad, f'{what}: {bad}')
    async def close(self, what):
        for e in self.errs:
            if KNOWN in e: known.add(e[:120])
            else: check(False, f'{what}: {e[:200]}')
        await self.ctx.close()

async def sizes(b):
    for w, h, touch in SIZES:
        tag = f'{w}x{h} ' + ('касания' if touch else 'мышь')
        g = await Game(b, (w, h), touch, store=LEARN).open(home=True)
        check(await g.ev('window.top!==window.self'), tag + ': игра не в рамке')
        await g.wait(500)
        x = await g.ev("({scr:__tiles.scr(),ch:document.querySelectorAll('#scr .way-ch li').length,plan:document.querySelectorAll('#scr .home-plan li').length})")
        check(x['scr'] == 'home' and (x['ch'] == 4 or h < 700), f'{tag}: новичка встречает не мастерская: {x}')
        await g.fits(tag + ' мастерская', True); await g.shot(f'{w}x{h}-home')
        check(await g.ev("__tiles.pf.on&&__mock.log.includes('gameStart')"), tag + ': SDK не принят')
        check(not await g.ev(SHOWS), tag + ': реклама при запуске')
        check(not await g.ev(LINKS), tag + f': внешние ссылки {await g.ev(LINKS)}')
        await g.play(); await g.wait(400); check(not await g.ev(SHOWS), tag + ': реклама при выходе из мастерской')
        await g.fits(tag + ' расклад'); await g.move(); await g.move(); await g.shot(f'{w}x{h}-play')
        await g.wait(600); check(await g.ev("__mock.log.includes('gameplayStart')"), tag + ': площадке не сообщено о начале партии')
        await g.settings(); await g.fits(tag + ' настройки', True); await g.shot(f'{w}x{h}-settings')
        check(not await g.ev(LINKS), tag + f': внешние ссылки в настройках {await g.ev(LINKS)}')
        if touch:
            await g.p.set_viewport_size({'width': h, 'height': w}); await g.wait(700)
            await g.fits(f'{tag} настройки после поворота', True)
            await g.tap('back') if await g.ev("!!document.querySelector('#scr [data-scr=\"back\"]')") else await g.ev('__tiles.closeScreen()')
            await g.wait(600); await g.ev("__tiles.card()&&document.querySelector('#g-card [data-act=\"resume\"]')&&0")
            await g.shot(f'{h}x{w}-rotated')
        print(tag + ': сыграно', flush=True); await g.close(tag)

async def inter(b):
    for size, touch in (((1440, 900), False), ((375, 667), True)):
        tag = f'показ между раскладами {size[0]}x{size[1]}'
        g = await Game(b, size, touch, q='level=3', store=LEARN, mock={'type': 'OK'}).open()
        await g.quick(); await g.wait(400); await g.click('#g-card [data-act="next"]')
        await g.locks(tag); check(not await g.ev(SHOWS), tag + ': показ в первые 180 с сеанса')
        await g.ev("window.name='200000'")
        await g.quick(); await g.wait(400); check(not await g.ev(SHOWS), tag + ': показ без перехода'); await g.click('#g-card [data-act="next"]')
        await g.until("!!document.getElementById('mock-ad')", 6000, 'показ после №4')
        s = await g.st(); check(s['ad']['on'] and s['ad']['hushed'] and s['lvl'] == 4, f'{tag}: во время показа игра не остановлена: {s}')
        check(await g.ev("document.getElementById('stage').hasAttribute('inert')"), tag + ': во время показа поле принимает ввод'); await g.shot(f'{size[0]}x{size[1]}-ad')
        await g.until('__tiles.level()===5&&!__tiles.ad().on&&!__tiles.ad().soft', what='№5 после показа'); await g.wait(1300)
        s = await g.st(); check(not s['ad']['on'] and not s['ad']['soft'] and not s['ad']['hushed'] and not s['ad']['hold'], f'{tag}: после показа игра не продолжилась: {s}')
        await g.move()
        await g.quick(); await g.wait(400); await g.click('#g-card [data-act="next"]'); await g.until('__tiles.level()===6&&!__tiles.card()', what='№6')
        check(await g.ev(SHOWS) == ['show:fullscreen'], f'{tag}: второй показ раньше чем через 180 с: {await g.ev(SHOWS)}')
        print(tag + ': сошлось', flush=True); await g.close(tag)

async def rew(b):
    for size, touch in (((1440, 900), False), ((414, 896), True)):
        tag = f'видео за помощь {size[0]}x{size[1]}'
        g = await Game(b, size, touch, q='level=3', store=LEARN, locale='ru-RU', mock={'lang': 'ru'}).open()
        await g.ev("window.name='400000'")
        await g.click('#g-frame [data-act="more"]'); await g.until("__tiles.card()==='askMore'", what='карточка третьего места')
        t = await g.ev(CARD); check('за видео' in t and 'рекламный ролик' in t, tag + ': на кнопке не сказано про видео: ' + t)
        await g.fits(tag + ' карточка'); await g.shot(f'{size[0]}x{size[1]}-offer')
        await g.click('#g-card [data-act="moreDo"]'); await g.until("!!document.getElementById('mock-ad')", 6000, 'видео')
        s = await g.st(); check(s['cap'] == 2 and s['ad']['on'] and s['ad']['hushed'], f'{tag}: место открылось до конца видео или игра не остановлена: {s}')
        await g.until('__tiles.state().cap===3&&!__tiles.ad().on', what='третье место после видео'); await g.wait(1300)
        s = await g.st(); check(s['cap'] == 3 and await g.ev(SHOWS) == ['show:rewarded'], f'{tag}: награда не одна: {s}')
        check(not s['ad']['on'] and not s['ad']['soft'] and not s['ad']['hushed'], f'{tag}: после видео игра не продолжилась: {s}')
        await g.quick(); await g.wait(400); await g.click('#g-card [data-act="next"]'); await g.locks(tag)
        check(await g.ev(SHOWS) == ['show:rewarded'], tag + ': показ между раскладами сразу после видео')
        print(tag + ': сошлось', flush=True); await g.close(tag)
    g = await Game(b, (375, 667), True, q='level=3', store=LEARN).open()
    await g.click('#g-frame [data-act="more"]'); await g.until("__tiles.card()==='askMore'")
    x = await g.ev("[...document.querySelectorAll('#g-card [data-act]')].map(e=>e.getAttribute('data-act'))")
    check(len(x) >= 2, f'видео: от предложения нельзя отказаться: {x}')
    await g.click('#g-card [data-act="%s"]' % next(a for a in x if a != 'moreDo')); await g.wait(600)
    s = await g.st(); check(s['cap'] == 2 and not s['card'] and not await g.ev(SHOWS), f'видео: отказ от предложения: {s}')
    await g.close('отказ от видео')

async def noad(b):
    for kind in ('closed', 'nofill', 'none', 'reject'):
        tag = 'отказ рекламы ' + kind
        g = await Game(b, (375, 667), True, q='level=3', store=LEARN, locale='ru-RU', mock={'ads': kind, 'lang': 'ru'}).open()
        await g.ev("window.name='400000'")
        await g.click('#g-frame [data-act="more"]'); await g.until("__tiles.card()==='askMore'"); await g.click('#g-card [data-act="moreDo"]')
        await g.wait(2600)
        s = await g.st(); said = ' | '.join([await g.ev(TIP), await g.ev(CARD), await g.ev("document.getElementById('live').textContent")])
        if kind == 'closed': check(s['cap'] == 2 and 'не досмотрено' in said, f'{tag}: награда без просмотра или нет сообщения: {s} «{said}»')
        else: check(not s['ad']['on'] and ('не' in said.lower()), f'{tag}: игроку не сказано, что видео нет: {s} «{said}»')
        print(f'   {kind}: мест {s["cap"]}, игроку сказано: «{said[:140]}»', flush=True)
        check(not s['ad']['on'] and not s['ad']['soft'] and not s['ad']['hushed'], f'{tag}: игра не продолжилась: {s}'); await g.shot('no-ad-' + kind)
        if s['card']: await g.ev("__tiles.card()")
        await g.quick() if not s['card'] else None
        if not s['card']:
            await g.wait(400); await g.click('#g-card [data-act="next"]'); await g.locks(tag); check(not (await g.st())['ad']['on'], tag + ': переход на №4 без рекламы задержан')
        await g.close(tag)
    print('отказ рекламы: сошлось', flush=True)

async def pause(b):
    g = await Game(b, (1440, 900), store={**LEARN, 'tiles-sound': 'on'}).open(); await g.move(); await g.wait(700)
    await g.ev("__mock.emit('pause');__mock.emit('pause')"); await g.wait(100); s = await g.st()
    check(s['ad']['soft'] and s['ad']['hushed'] and await g.ev("__mock.log.at(-1)") in ('pause', 'gameplayStop'), f'пауза площадки не принята: {s}')
    await g.ev("__mock.emit('resume');__mock.emit('resume')"); await g.wait(100); s = await g.st()
    check(not s['ad']['soft'] and not s['ad']['hushed'], f'игра не продолжилась после паузы площадки: {s}')
    await g.ev("__mock.sound('mute')"); s = await g.st(); check(s['ad']['hushed'] and not s['ad']['soft'], f'звук площадки не выключил звук игры: {s}')
    await g.ev("__mock.emit('pause');__mock.emit('resume')"); s = await g.st(); check(s['ad']['hushed'] and not s['ad']['soft'], f'конец паузы вернул звук, выключенный площадкой: {s}')
    await g.ev("__mock.sound('unmute');__mock.sound('mute:music')"); s = await g.st(); check(not s['ad']['hushed'], f'звук не вернулся: {s}')
    check(await g.ev("localStorage.getItem('tiles-sound')") == 'on', 'настройка звука игрока изменилась')
    await g.ev("__mock.ad('fullscreen:start')"); await g.wait(100); n = (await g.st())['n']
    q = await g.ev(f'({PT})("#g-board .tile")')
    await g.p.mouse.click(*q) if q else None
    s = await g.st(); check(s['ad']['soft'] and s['ad']['hushed'] and await g.ev("!document.querySelector('.tile.sel')"), f'реклама площадки: ввод в игру открыт: {s}')
    await g.ev("__mock.ad('fullscreen:close',true)"); await g.wait(1300); s = await g.st(); check(not s['ad']['soft'] and not s['ad']['hushed'], f'после рекламы площадки игра не продолжилась: {s}')
    await g.move(); await g.close('пауза')
    g = await Game(b, (375, 667), True, store=LEARN, mock={'init': 'late', 'lang': 'en', 'type': 'VK'}, locale='en-US').open()
    check(not await g.ev('__tiles.pf.on') and await g.ev('document.documentElement.lang') == 'en', 'до ответа площадки игра не на языке браузера')
    await g.until("__tiles.pf.on&&document.documentElement.lang==='ru'&&document.title===" + json.dumps(TITLE['ru']), 9000, 'поздний ответ площадки')
    check('gameStart' in await g.ev('__mock.log'), 'поздней площадке не сообщено о готовности'); await g.close('поздний SDK')
    print('пауза и звук: сошлось', flush=True)

async def langs(b):
    for mock, saved, locale, lang in [({'type': 'OK', 'lang': 'en'}, 'en', 'en-US', 'ru'), ({'type': 'VK', 'lang': 'en'}, None, 'en-US', 'ru'),
                                      ({'type': 'VK', 'lang': 'ru'}, 'en', 'ru-RU', 'en'), ({'type': 'PARTNER', 'tag': 'pikabu', 'lang': 'en'}, None, 'en-US', 'ru'),
                                      ({'type': 'CUSTOM', 'lang': 'fr'}, None, 'ru-RU', 'en'), ({'type': 'CUSTOM', 'lang': 'pt'}, None, 'en-US', 'pt'),
                                      ({'type': 'CUSTOM', 'lang': 'ru'}, None, 'en-US', 'ru'), ({'type': 'CUSTOM', 'lang': 'en'}, 'pt', 'ru-RU', 'pt')]:
        tag = f'язык {mock} выбор {saved}'
        g = await Game(b, (375, 667), True, store={**LEARN, **({'tiles-lang': saved} if saved else {})}, mock=mock, locale=locale).open()
        await g.until('__tiles.pf.on', 6000)
        got = await g.ev('[document.documentElement.lang,document.title]')
        check(got[0] == lang and (lang == 'pt' or got[1] == TITLE[lang]), f'{tag}: {got} вместо {lang}')
        await g.settings()
        n = await g.ev("[...document.querySelectorAll('#scr [data-scr=\"lang\"]')].map(e=>e.dataset.v)")
        check(n == (['ru'] if mock['type'] == 'OK' else ['ru', 'en', 'pt']), f'{tag}: языки в настройках {n}')
        if mock['type'] == 'OK':
            text = await g.ev("document.getElementById('scr').innerText")
            latin = [w for w in text.replace('Русский', '').split() if w.isascii() and w.isalpha() and len(w) > 2]
            check(not latin, f'{tag}: на OK в настройках не всё по-русски: {latin[:6]}')
            check(await g.ev("localStorage.getItem('tiles-lang')") == 'en', tag + ': выбор игрока стёрт')
            await g.fits(tag, True); await g.shot('ok-settings')
        elif saved is None:
            await g.tap('lang"][data-v="en'); await g.until("document.documentElement.lang==='en'", 3000, 'выбор языка в настройках')
            check(await g.ev("localStorage.getItem('tiles-lang')") == 'en' and await g.ev('document.title') == TITLE['en'], tag + ': выбор игрока не запомнен')
        await g.close(tag)
    print('язык: сошлось', flush=True)

async def cloud(b):
    g = await Game(b, store=LEARN).open(); await g.until('__tiles.pf.on&&__tiles.pf.cloud()', 6000)
    await g.quick(); await g.until("/\"v\":/.test(String(__mock.fields.progress))&&__mock.log.includes('sync')", 15000, 'победа в облаке')
    rec = await g.ev('String(__mock.fields.progress)'); size = len(rec.encode('utf-8'))
    check(size < 10000, f'облако: запись {size} байт, больше рекомендованных 10 КБ'); await g.close('облако: запись')
    g = await Game(b, mock={'progress': rec}).open(); await g.wait(600)
    p = json.loads(await g.ev("localStorage.getItem('tiles-progress')") or '{"best":{}}')
    check('1' in p['best'], f'облако: запись из поля progress не принята: {p.get("best")}'); await g.close('облако: чтение')
    g = await Game(b, mock={'progress': ''}, store=LEARN).open(); await g.until('__tiles.pf.cloud()', 6000); await g.quick(); await g.wait(400)
    await g.p.reload()
    for _ in range(200):
        g.f = next((f for f in g.p.frames if f.url.startswith(INNER)), None)
        if g.f: break
        await g.wait(50)
    await g.until("typeof __tiles==='object'&&__tiles.state()&&__tiles.pf.on", 15000); await g.wait(800)
    p = json.loads(await g.ev("localStorage.getItem('tiles-progress')")); check('1' in p['best'], f'облако: пустое облако стёрло местный прогресс: {p.get("best")}')
    await g.close('облако: пустое')
    for mock in ({'player': 'slow', 'slow': 6000, 'progress': ''}, {'player': 'fail'}, {'progress': '{broken'}):
        g = await Game(b, mock=mock, store=LEARN).open(); await g.quick(); await g.wait(1500)
        p = json.loads(await g.ev("localStorage.getItem('tiles-progress')"))
        check('1' in p['best'] and not await g.ev("__mock.log.includes('set:progress')"), f'облако {mock}: игра не идёт на местной записи или пишет в непрочитанное облако')
        if 'slow' in mock:
            await g.until("__mock.log.includes('set:progress')&&/\"v\":/.test(String(__mock.fields.progress))", 30000, 'запись после опоздавшего облака')
        await g.close(f'облако {mock}')
    print(f'облако: сошлось, запись {size} байт', flush=True)

async def release(b):
    g = await Game(b, (1440, 900), url=REL, store=LEARN).open()
    await g.until("window.__mock&&__mock.log.includes('gameStart')", 8000, 'SDK принят')
    gets = [r for r in g.reqs if r.startswith('GET')]
    check(len(gets) == 1 and gets[0].endswith(f'?projectId={ID}&publicToken={TOKEN}&callback=onGPInit'), f'готовая сборка: SDK запрошен не один раз: {g.reqs}')
    check(await g.ev('typeof window.__tiles') == 'undefined', 'готовая сборка: служебные ручки на месте')
    check(not await g.ev(SHOWS), 'готовая сборка: реклама при запуске')
    check(not await g.ev(LINKS), 'готовая сборка: внешние ссылки')
    await g.click('#g-board .tile'); await g.wait(400); await g.fits('готовая сборка'); await g.shot('release'); await g.close('готовая сборка')
    took = []
    for size, touch in (((375, 667), True), ((1920, 1080), False)):
        g = await Game(b, size, touch, url=REL, blocked=True, store=LEARN).open(); took.append(g.took)
        check(len(g.reqs) >= 4 and g.took < 8, f'SDK заблокирован: запуск занял {g.took:.1f} с, запросов {len(g.reqs)}')
        await g.click('#g-board .tile'); await g.wait(6000)
        check(not await g.f.query_selector('#mock-ad') and await g.ev("document.querySelectorAll('#g-board .tile').length") > 0, 'SDK заблокирован: игра не идёт')
        await g.fits('SDK заблокирован'); await g.shot(f'blocked-{size[0]}x{size[1]}'); await g.close('SDK заблокирован')
    print(f'готовая сборка: сошлось, без SDK запуск за {max(took):.1f} с', flush=True)

async def main():
    subprocess.run(['node', 'tools/build-gamepush.mjs', '--dev'], cwd=ROOT, check=True, stdout=subprocess.DEVNULL, env={**os.environ, 'GAMEPUSH_PROJECT_ID': ID, 'GAMEPUSH_PUBLIC_TOKEN': TOKEN})
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, 'host.html'), 'w', encoding='utf-8') as f:
        f.write('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;overflow:hidden">'
                '<iframe allow="autoplay" style="display:block;border:0;width:100vw;height:100vh"></iframe>'
                f'<script>const q=location.search.slice(1).split("&"),u={{dev:{json.dumps(DEV)},rel:{json.dumps(REL)}}}[q.shift()];document.querySelector("iframe").src=u+(q.length?"?"+q.join("&"):"")</script>')
    srv = subprocess.Popen(['node', os.path.join(ROOT, 'tools', 'serve.mjs'), '.', str(PORT)], cwd=ROOT, env={k: v for k, v in os.environ.items() if k != 'PORT'}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    if srv.poll() is not None: sys.exit(f'сервер не поднялся: порт {PORT} занят? Задайте другой через --port')
    try:
        async with async_playwright() as pw:
            b = await launch(pw, 'chromium')
            steps = {'sizes': sizes, 'inter': inter, 'rew': rew, 'noad': noad, 'pause': pause, 'langs': langs, 'cloud': cloud, 'release': release}
            only = sys.argv[sys.argv.index('--only') + 1].split(',') if '--only' in sys.argv else list(steps)
            for k in only:
                try: await asyncio.wait_for(steps[k](b), 300)
                except Exception as x: check(False, f'сценарий {k} остановился: ' + (type(x).__name__ + ' ' + ' / '.join(l.strip() for l in str(x).split('\n')[:3]))[:400])
            await b.close()
    finally:
        srv.terminate()
    if known: print('есть и без GamePush (сборка для Яндекс Игр, №5 на 375×667), в счёт не идёт:', sorted(known))
    print('итого не сошлось:', len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
