# Проверка игры живыми нажатиями: motion-python tools/e2e.py [адрес] [имена сценариев через запятую]
# Каждый сценарий открывает чистый браузер, нажимает по видимым точкам плиток и сверяет состояние. Печатает «ок» или причину.
# Сервер игры скрипт сам не поднимает: сначала `npm run dev` (порт 8780) в папке игры. Сервер рейтинга сценарии rate* поднимают и гасят сами (нужен node). Другой адрес — первым аргументом
# (motion-python tools/e2e.py http://localhost:8781/ cap,names) или переменной TILES_BASE; чтобы выбрать сценарии при адресе из переменной, первым аргументом поставьте «-».
import re
import asyncio, json, os, sys, time
from playwright.async_api import async_playwright
from quiet import launch   # браузер только без звука: прогоны идут на рабочем компьютере
BASE = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] != '-' else os.environ.get('TILES_BASE', 'http://localhost:8780/')
if not BASE.endswith('/'): BASE += '/'
ONLY = sys.argv[2].split(',') if len(sys.argv) > 2 else None
# видимая точка элемента: та, в которую попадёт палец
PT = '''sel=>{const e=document.querySelector(sel);if(!e)return null;const f=e.querySelector('.t-face')||e,r=f.getBoundingClientRect();
 for(const fy of [.5,.8,.2,.92,.08,.65,.35])for(const fx of [.5,.85,.15,.94,.06,.7,.3]){const x=r.left+r.width*fx,y=r.top+r.height*fy,h=document.elementFromPoint(x,y);if(h&&e.contains(h))return [x,y]}return null}'''
# часы: localStorage.__off в миллисекундах сдвигает дату, таймеры идут как обычно
CLOCK = '''(()=>{const R=Date,off=()=>+(window.name||0);class D extends R{constructor(...a){a.length?super(...a):super(R.now()+off())}static now(){return R.now()+off()}}window.Date=D})();'''
YDAY = "(()=>{const d=new Date(Date.now()-864e5*%d);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})()"
class Fail(Exception): pass
# раскладка устоялась: окно нужного размера (если задано), раздача кончилась, положения и высота экрана не меняются два кадра подряд.
# Фиксированная пауза под нагрузкой оказывалась короче пересчёта: сценарий снимал прежнюю раскладку и ошибался.
SETTLED = """async q=>{const raf=()=>new Promise(r=>requestAnimationFrame(r)),S=document.getElementById('scr'),
  sig=()=>innerWidth+'x'+innerHeight+'|'+S.scrollHeight+'|'+[...document.querySelectorAll('#scr svg.ws,#scr button,#g-frame .tile,#g-frame [data-act]')].map(e=>{const r=e.getBoundingClientRect();return Math.round(r.left*2)+','+Math.round(r.top*2)+','+Math.round(r.width*2)}).join(';');
  let a=null,same=0;const t0=performance.now();
  while(performance.now()-t0<8000){await raf();const b=sig(),ok=(!q||(innerWidth===q[0]&&innerHeight===q[1]))&&!document.getAnimations().some(x=>x.animationName==='deal-in');
    if(ok&&b===a){if(++same>=2)return true}else same=0;a=b}
  return false}"""
def need(ok, what):
    if not ok: raise Fail(what)
async def poll(cond, ms=6000, step=50):
    # ждать события на стороне сценария (счётчик запросов и подобное), а не фиксированный срок
    t = time.time()
    while time.time() - t < ms / 1000:
        if cond(): return True
        await asyncio.sleep(step / 1000)
    return False
class G:
    def __init__(s, page): s.p = page
    async def ev(s, js): return await s.p.evaluate(js)
    async def st(s): return json.loads(await s.ev("JSON.stringify({n:__tiles.state().gone.filter(x=>!x).length,shelf:__tiles.state().shelf,cap:__tiles.state().cap,card:__tiles.card(),mode:__tiles.mode(),lvl:__tiles.level(),tip:__tiles.tip(),k:__tiles.state().shelved,sel:__tiles.sel()})"))
    async def click(s, sel):
        if sel.startswith('#g-card'): await s.wait(380)     # первые 350 мс карточка нажатий не принимает: так двойное нажатие её не закрывает
        q = await s.ev(f'({PT})({json.dumps(sel)})')
        if not q: raise Fail('не нажать ' + sel)
        await s.p.mouse.click(*q)
    async def scr(s): return await s.ev("document.getElementById('scr').hidden?null:__tiles.scr()")
    async def tap(s, a, **k):
        # кнопка открытого экрана (мастерская, «Уровни», «Награды», «Настройки», перенос): первые 350 мс экран нажатий не принимает
        await s.wait(380); sel = '#scr [data-scr="%s"]' % a + ''.join('[data-%s="%s"]' % q for q in k.items())
        q = await s.ev(f"(sel=>{{const e=document.querySelector(sel);if(!e)return null;e.scrollIntoView({{block:'center'}});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}})({json.dumps(sel)})")
        if not q: raise Fail('на экране нет ' + sel)
        await s.p.mouse.click(*q)
    async def act(s, a):
        # открыт экран поверх игры: нажимается его кнопка
        if await s.scr(): return await s.tap(a)
        # правила лежат в паузе, настройки тоже; «Уровни», «Награды» и узор дня — в мастерской («Домой»)
        if await s.ev('__tiles.card()') and await s.ev(f"!!document.querySelector('#g-card [data-act=\"{a}\"]')"): return await s.click(f'#g-card [data-act="{a}"]')
        if a in ('path', 'awards', 'day', 'claim', 'panno', 'order'):
            if await s.ev('__tiles.card()') == 'menu': await s.click('#g-card [data-act="home"]')
            else: await s.click(('#g-card ' if await s.ev('__tiles.card()') else '#g-frame ') + '[data-act="home"]')
            await s.until("__tiles.scr()==='home'", what='мастерская'); return await s.tap(a)
        if a in ('rules', 'settings') and not await s.ev('__tiles.card()') and not await s.ev(f"!!document.querySelector('#g-frame [data-act=\"{a}\"]')"): await s.act('menu')
        if not await s.ev('__tiles.card()') and await s.ev(f"(e=>!!e&&!e.getClientRects().length&&!!document.querySelector('#g-tip .over'))(document.querySelector('#g-frame [data-act=\"{a}\"]'))"): await s.click('#g-tip .tip'); await s.wait(150)
        await s.click(('#g-card ' if await s.ev('__tiles.card()') else '#g-frame ') + f'[data-act="{a}"]')
    async def tile(s, i): await s.click(f'.tile[data-id="{i}"]')
    async def wait(s, ms): await s.p.wait_for_timeout(ms)
    async def settled(s, size=None):
        if not await s.p.evaluate(SETTLED, size): raise Fail('раскладка не устоялась' + (f' в окне {size[0]}×{size[1]}' if size else ''))
    async def until(s, js, ms=6000, what=''):
        try: await s.p.wait_for_function(js, timeout=ms)
        except Exception: raise Fail('не дождались: ' + (what or js))
    async def pair(s, a, b):
        n = await s.ev('PURE.moves(__tiles.state()).length'); await s.tile(a); one = await s.ev('__tiles.sel()'); await s.tile(b)
        if await s.ev('PURE.moves(__tiles.state()).length') == n: raise Fail(f'пара {a}-{b} не ушла: после первого нажатия выбрана {one}, сейчас {await s.st()}')
    async def shelf(s, a):
        k = (await s.st())['shelf']; await s.tile(a)
        # место может быть ещё закрыто плиткой полки, которая съезжает на освободившееся место (через 0,56 с после пары): нажатие в самый её край WebKit отдаёт плитке
        try: await s.p.wait_for_function(f"(()=>{{const q=document.querySelector('rect.slot[data-cell=\"{len(k)}\"]');if(!q)return true;const r=q.getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===q}})()", timeout=1500)
        except Exception: pass
        await s.click(f'rect.slot[data-cell="{len(k)}"]'); await s.wait(430)
        # под нагрузкой полёт начинается позже: ждём, пока плитка окажется на месте полки, иначе следующее нажатие попадёт в неё
        await s.until(f"(()=>{{const e=document.querySelector('.tile[data-id=\"{a}\"]');if(!e||!__tiles.state().shelf.includes({a}))return true;const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return [...document.querySelectorAll('rect.slot')].some(q=>{{const p=q.getBoundingClientRect();return x>p.left&&x<p.right&&y>p.top&&y<p.bottom}})}})()", 4000, f'плитка {a} на полке')
    async def solve(s):
        for m in await s.ev('PURE.solve(__tiles.state(),20000).moves'):
            await (s.pair(m['a'], m['b']) if m['t'] == 'pair' else s.shelf(m['a']))
    async def won(s, b=False):
        # первая победа кампании открывает карточку с мастерской; сценарии о счёте и повторе идут в сводку кнопкой «Счёт и повтор» (b=True — остаться)
        try: await s.until("__tiles.card()==='done'", what='карточка победы')
        except Fail as x: raise Fail(f'{x}; на экране {await s.st()}')
        if not b and await s.ev("!!document.querySelector('#g-card [data-act=details]')"): await s.wait(350); await s.click('#g-card [data-act="details"]'); await s.wait(150)
    async def text(s, sel='#g-card'): return await s.ev(f"[...document.querySelectorAll('{sel} text')].map(e=>e.textContent).join(' ')")
    async def tx(s, sel): return await s.ev(f"(e=>e?e.textContent:'')(document.querySelector({json.dumps(sel)}))")
    async def back(s):
        # мастерская, открытая при входе поверх партии или карточки, убирается без действия: сценарию нужна сама партия
        if await s.scr(): await s.ev('__tiles.closeScreen()'); await s.wait(120)
    async def reload(s, home=False):
        await s.p.reload(); await s.wait(400)
        if not home: await s.back()
    async def goto(s, url, ms=500, home=False):
        await s.p.goto(url); await s.wait(ms)
        if not home: await s.back()
    async def ls(s, k): return json.loads(await s.ev(f"JSON.stringify(localStorage.getItem('{k}'))"))
# особые плитки (под замком, морозные) и карточки знакомства с ними проверяет свой сценарий (fx=True)
# прежние сценарии проверяют свою механику на прежних раздачах: особые плитки у них выключены переключателем (?flags=fx:0 дописывается к адресу до запуска игры)
FX_SEEN = "(()=>{try{const u=new URL(location.href),f=u.searchParams.get('flags')||'';if(!/(^|,)fx:/.test(f)){u.searchParams.set('flags',f?f+',fx:0':'fx:0');history.replaceState(null,'',u)}}catch(e){}})();if(!sessionStorage.zfx){sessionStorage.zfx=1;try{const o=JSON.parse(localStorage.getItem('tiles-learn')||'{}');o.fxLock=1;o.fxIce=1;localStorage.setItem('tiles-learn',JSON.stringify(o))}catch(e){}}"
async def opened(b, errs, w=375, h=812, q='', ls=None, init='', ctx=None, home=False, until='load', fx=False, **k):
    k_home = home; c = ctx or await b.new_context(viewport={'width': w, 'height': h}, **k)
    g = await c.new_page(); g.on('pageerror', lambda e: errs.append(str(e)[:300]))
    await g.add_init_script(CLOCK + init)
    if ls: await g.add_init_script("if(!sessionStorage.z){sessionStorage.z=1;const o=(" + ls + ");for(const k in o)localStorage.setItem(k,typeof o[k]=='string'?o[k]:JSON.stringify(o[k]))}")
    if not fx: await g.add_init_script(FX_SEEN)
    await g.goto(BASE + q, wait_until=until); await g.wait_for_timeout(500)
    # вернувшегося игрока без начатой партии встречает мастерская: прежние сценарии идут с неё на поле главной кнопкой
    if not k_home and await g.evaluate("!document.getElementById('scr').hidden"): await G(g).tap('play'); await g.wait_for_timeout(250)
    return G(g), c
PANNO = lambda n, last=1: "{'tiles-learn':{first:1,idle:1,other:1,top:1,side:1,level:9},'tiles-panno':{v:1,got:[" + ','.join('{m:%d,date:%s}' % (17 + i, YDAY % (n - 1 - i + last)) for i in range(n)) + "],days:{},wins:{}}}"
LEARNT = "{'tiles-learn':{first:1,idle:1,other:1,top:1,side:1,level:9}}"

async def levels(b, e, w, h):
    g, _ = await opened(b, e, w, h)
    for n in range(1, 8):
        s = await g.st(); need(s['lvl'] == n and s['card'] is None, f'№{n}: {s}')
        await g.solve(); await g.won()
        if n == 1:
            t = await g.text(); need('узор' not in t.lower(), 'на карточке №1 остался узор прежнего панно (PN-08): ' + t)
        await g.act('next'); await g.wait(700)
    p = json.loads(await g.ls('tiles-panno') or '{"got":[]}'); need(len(p['got']) == 0, 'прежнее панно выросло: узоров ' + str(len(p['got'])))
async def s_phone(b, e): await levels(b, e, 375, 812)
async def s_side(b, e): await levels(b, e, 812, 375)
async def s_desk(b, e): await levels(b, e, 1280, 720)
async def s_small(b, e): await levels(b, e, 320, 568)

async def s_lesson(b, e):
    '''№1: цель и помощь после паузы; №2: урок полки от пустого поля пар до снятой с полки пары'''
    g, _ = await opened(b, e)
    need('Нажмите на две одинаковые' in await g.text('#g-tip'), 'нет цели')
    await g.wait(5300); s = await g.st(); need(s['tip'] and s['tip']['k'] == 'idle' and len(s['tip']['ids']) == 2, 'нет пары после паузы')
    await g.wait(5500); need((await g.st())['tip']['ids'] == s['tip']['ids'], 'подсказка сменилась сама')
    await g.pair(*s['tip']['ids']); await g.wait(200); need(await g.text('#g-tip') == '', 'цель осталась после первой пары')
    await g.solve(); await g.won(); await g.act('next'); await g.wait(700)
    # чужая плитка: пояснение один раз
    q = await g.ev("(()=>{const s=__tiles.state(),o=s.tiles.map((t,i)=>i).filter(i=>PURE.open(s,i)),a=o[0];return [a,o.find(i=>s.tiles[i].face!==s.tiles[a].face)]})()")
    await g.tile(q[0]); await g.tile(q[1]); need('Теперь выбрана другая' in await g.text('#g-tip'), 'нет пояснения о другой плитке: ' + await g.text('#g-tip'))
    await g.tile(q[1]); await g.wait(150)
    for why in ('top', 'side'):
        i = await g.ev(f"__tiles.state().tiles.findIndex((t,i)=>PURE.why(__tiles.state(),i)==='{why}'&&({PT})('.tile[data-id=\"'+i+'\"]'))")
        if i < 0: continue
        await g.tile(i); s = await g.st(); need(s['tip'] and s['tip']['k'] == why, 'нет причины ' + why)
        await g.tile(i); await g.wait(50); s = await g.st(); need(not s['tip'], 'причина повторилась ' + why)
    for a, c in ((5, 6), (4, 7), (11, 12), (10, 23), (19, 21), (3, 9)): await g.pair(a, c); await g.wait(120)
    await g.until("__tiles.tip()&&__tiles.tip().k==='shelf'", 4500, 'урок полки')
    # RK-02: в первом эпизоде без пар игра плитку не называет — предлагает выбрать самому (или задаёт вопрос RK-18); точный совет даёт кнопка
    s = await g.st(); t = await g.text('#g-tip'); need(not s['tip'].get('ids') and s['tip']['slot'] and t in ('Пар нет. Выберите светлую плитку и отложите её на полку', 'Что отложить, чтобы открыть сразу две пары?'), 'первый эпизод: ' + t)
    need(await g.ev('__tiles.cur().h||0') == 0, 'автосовет списал подсказку'); await g.act('hint'); await g.wait(200)
    s = await g.st(); need(s['tip']['ids'] == [0] and s['tip']['slot'], 'не тот ключ: ' + str(s['tip'])); t = await g.text('#g-tip')
    need('тложите верхнюю левую ложку на полку. Откроется вторая рыба.' in t and await g.ev('__tiles.cur().h') == 1, t)
    await g.tile(0); need((await g.st())['tip'], 'подсказка пропала при нажатии на свою плитку')
    await g.click('rect.slot[data-cell="0"]'); await g.until("__tiles.tip()&&__tiles.tip().k==='take'", 2500, 'снимите рыб')
    ids = (await g.st())['tip']['ids']; await g.pair(*ids); await g.wait(400)
    await g.solve(); await g.won(); need('Счёт' in await g.text(), 'на №2 нет счёта')
    need(json.loads(await g.ls('tiles-learn')).get('back') == 1, 'урок не закончен')

async def s_old(b, e):
    '''партия №4 прежней сборки: то же поле, старая запись цела'''
    f = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../tests/fixtures/v1-save.json'))); old = f['save']
    g, _ = await opened(b, e, ls="{'tiles-save':" + json.dumps(old) + "}")
    s = await g.st(); need(s['lvl'] == 4 and s['mode'] == 'main' and s['card'] is None, str(s))
    q = json.loads(await g.ev("JSON.stringify({tiles:__tiles.state().tiles,gone:__tiles.state().gone,shelf:__tiles.state().shelf})")); need(q == f['state'], 'положение не совпало с прежней сборкой')
    need(await g.ls('tiles-save') == old, 'старая запись изменена'); need(await g.ls('tiles-towers') == 'a', 'вариант башен')
    a = await g.ev('JSON.stringify(PURE.moves(__tiles.state()))'); await g.reload(); need(a == await g.ev('JSON.stringify(PURE.moves(__tiles.state()))') and len(json.loads(a)) > 0, 'ходы потерялись')
    need('зор' not in await g.text('#g-frame'), 'над полем осталась строка узора (UI-03)')
    await g.act('home'); await g.wait(450); need(not await g.ev("!!document.querySelector('#scr [data-scr=claim]')"), 'подарок прежнего панно ещё предлагается (PN-08)')

async def s_tabs(b, e):
    '''две вкладки: отставшая показывает новое положение и не затирает его'''
    a, c = await opened(b, e, ls=LEARNT); z, _ = await opened(b, e, ctx=c)
    m = await a.ev('PURE.solve(__tiles.state(),20000).moves'); await a.pair(m[0]['a'], m[0]['b']); await a.wait(500)
    need((await z.st())['n'] == 10, 'вторая вкладка не обновилась'); s0 = await a.ls('tiles-main'); await z.wait(300); need(await a.ls('tiles-main') == s0, 'вкладки перезаписывают друг друга')
    await z.pair(m[1]['a'], m[1]['b']); await z.wait(500); need((await a.st())['n'] == 8, 'первая вкладка не обновилась')
    await a.solve(); await a.won(); await z.wait(500)
    await a.wait(1700); w = [x for x in json.loads(await z.ls('tiles-log')) if x['e'] == 'board_win']; need(len(w) == 1, f'побед в журнале {len(w)}')

async def s_nostore(b, e):
    '''хранилище недоступно: предупреждение до первого хода, игра идёт, переход в пример и обратно ничего не теряет'''
    g, _ = await opened(b, e, init="Object.defineProperty(window,'localStorage',{get(){throw new Error('нет')}});")
    need('браузер' in (await g.text('#g-tip')).lower() or 'сохран' in (await g.text('#g-tip')).lower(), await g.text('#g-tip'))
    m = await g.ev('PURE.solve(__tiles.state(),20000).moves'); await g.pair(m[0]['a'], m[0]['b']); await g.wait(500); need('сохран' not in (await g.text('#g-tip')).lower(), 'предупреждение осталось')
    await g.act('rules'); await g.act('try'); await g.wait(500); need((await g.st())['mode'] == 'train', 'пример'); await g.act('exit'); await g.wait(500); s = await g.st(); need(s['mode'] == 'main' and s['n'] == 10, str(s))
    await g.solve(); await g.won(); await g.act('next'); await g.wait(500); need((await g.st())['lvl'] == 2, '№2')

async def s_full(b, e):
    '''запись сорвалась посреди партии: сообщение, «повторить», партия не теряется'''
    g, _ = await opened(b, e, ls=LEARNT, init="{const f=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(window.__full&&k!=='tiles-probe')throw new DOMException('QuotaExceededError');return f.call(this,k,v)}};")
    m = await g.ev('PURE.solve(__tiles.state(),20000).moves'); await g.ev('window.__full=1;0'); await g.pair(m[0]['a'], m[0]['b']); await g.wait(500)
    need(await g.ev("!!document.querySelector('.tip[data-tip=resave]')"), 'нет сообщения о записи'); await g.ev('window.__full=0;0'); await g.click('.tip'); await g.wait(200)
    need(not await g.ev("!!document.querySelector('.tip[data-tip=resave]')"), 'сообщение осталось'); await g.reload(); need((await g.st())['n'] == 10, 'ход потерян')
    # память так и не освободилась: шапка возвращается, игра идёт, запись повторяется сама
    g, _ = await opened(b, e, 390, 844, ls=LEARNT[:-2] + ",series:1}}", q='?level=6', init="{const f=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(window.__full&&k!=='tiles-probe')throw new DOMException('QuotaExceededError');return f.call(this,k,v)}};")
    m = await g.ev('PURE.solve(__tiles.state(),20000).moves'); await g.ev('window.__full=1;0'); await g.pair(m[0]['a'], m[0]['b']); await g.wait(700); await g.click('.tip'); await g.wait(150); need('Пока не получается' in await g.text('#g-tip'), await g.text('#g-tip'))
    HD = "getComputedStyle(document.querySelector('.hd')).display"
    await g.tile(m[1]['a']); await g.wait(150); need(await g.ev(HD) != 'none', 'шапка скрыта'); await g.tile(m[1]['b']); await g.wait(700); need(await g.ev(HD) != 'none', 'шапка скрыта после хода'); n = (await g.st())['n']
    await g.ev('window.__full=0;0'); await g.pair(m[2]['a'], m[2]['b']); await g.wait(500); await g.reload(); need((await g.st())['n'] == n - 2, 'ходы не дописались')

PATH = '''(to=>{const at=()=>document.activeElement&&document.activeElement.dataset.id,go=(id,k)=>{document.querySelector('.tile[data-id="'+id+'"]').focus();document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true}));return at()};
 const all=['ArrowRight','ArrowDown','ArrowLeft','ArrowUp'];let from=at(),pre=[];if(from==null){dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));from=at();document.activeElement.blur();pre=['ArrowRight']}
 const seen={[from]:pre},q=[from];while(q.length){const c=q.shift();if(+c===to){if(pre.length)document.activeElement.blur();else document.querySelector('.tile[data-id="'+from+'"]').focus();return seen[c]}for(const k of all){const n=go(c,k);if(n!=null&&!(n in seen)){seen[n]=[...seen[c],k];q.push(n)}}}return null})'''
async def s_keys(b, e):
    '''№1 целиком с клавиатуры, правила и пример тоже'''
    g, _ = await opened(b, e, 1280, 720); k = g.p.keyboard
    for m in await g.ev('PURE.solve(__tiles.state(),20000).moves'):
        for i in (m['a'], m['b']):
            # путь по стрелкам ищется перебором тех же клавиш, потом нажимается по-настоящему
            for _ in range(4):
                path = await g.ev(PATH + f"({i})")
                need(path is not None, f'к плитке {i} нет пути стрелками')
                for d in path: await k.press(d)
                if await g.ev(f"document.activeElement.dataset.id==='{i}'"): break   # снятая пара могла исчезнуть посреди пути и вернуть фокус
            need(await g.ev(f"document.activeElement.dataset.id==='{i}'"), f'не дойти до плитки {i}'); await k.press('Enter'); await g.wait(60)
        await g.wait(650)
        if not (await g.st())['card'] and (await g.st())['n']: need(await g.ev("document.activeElement.dataset.id!=null&&PURE.open(__tiles.state(),+document.activeElement.dataset.id)"), 'после пары фокус потерян')
    await g.won(); need(await g.ev("document.activeElement.dataset.act") == 'next', 'фокус не на «Дальше»'); await k.press('Tab'); need(await g.ev("document.activeElement.dataset.act") == 'repeat', 'Tab не перешёл на «Повторить»'); await k.press('Tab'); need(await g.ev("document.activeElement.dataset.act") == 'home', 'Tab не перешёл на «Домой»'); await k.press('Tab'); need(await g.ev("document.activeElement.dataset.act") == 'next', 'Tab вышел из карточки'); await g.wait(300); await k.press('Enter'); await g.wait(800)
    need((await g.st())['lvl'] == 2, 'Enter не открыл №2'); await k.press('h'); await g.wait(200); need((await g.st())['tip']['k'] == 'hint', 'H')
    await k.press('Escape'); need(not (await g.st())['tip'], 'Esc не убрал подсказку')

async def s_calm(b, e):
    '''меньше движения: кольца и текст вместо света'''
    g, _ = await opened(b, e, ls=LEARNT, q='?level=3', reduced_motion='reduce')
    m = await g.ev("(()=>{const s=__tiles.state();return PURE.pairs(s).find(([a,b])=>PURE.fresh(s,PURE.pair(s,a,b)).length)})()"); await g.pair(*m); await g.wait(300)
    t = await g.text('#g-tip'); need(t != '', 'нет текста об открывшихся'); await g.solve(); await g.won()

async def s_cards(b, e):
    '''перемешать и ещё место: сначала объяснение; «ходов нет» и тупик не ставят подпись, пока не проверено'''
    g, _ = await opened(b, e, ls=LEARNT, q='?level=2')
    await g.act('shuffle'); await g.wait(200); need((await g.st())['card'] == 'askShuffle', 'нет объяснения'); await g.act('close'); await g.wait(200); s0 = await g.st(); need(s0['card'] is None, 'карточка осталась')
    await g.act('shuffle'); await g.wait(800); need(await g.ev('__tiles.state().shuffles') == 1, 'не перемешал со второго раза')
    await g.act('more'); await g.wait(200); need((await g.st())['card'] == 'askMore', 'нет объяснения места'); await g.act('moreDo'); await g.wait(300); need((await g.st())['cap'] == 3, 'место не открылось')
    await g.act('undo'); await g.wait(600); need((await g.st())['card'] is None, 'карточка после отмены')
    # «Ходов нет» на №3: полка занята, пар нет. Партия до остановки находится случайной игрой
    g, _ = await opened(b, e, ls=LEARNT, q='?level=3')
    mv = await g.ev("(()=>{const r=PURE.rng(7);for(let k=0;k<4000;k++){let s=__tiles.state();const out=[];while(!PURE.cleared(s)){if(PURE.stuck(s)&&s.shelf.length===2)return out;const ps=PURE.pairs(s),os=s.shelf.length<2?s.tiles.map((t,i)=>i).filter(i=>PURE.open(s,i)&&!s.shelf.includes(i)):[];if(!ps.length&&!os.length)break;if(os.length&&(r()<.4||!ps.length)){const a=os[Math.floor(r()*os.length)];out.push({t:'shelf',a});s=PURE.shelve(s,a)}else{const [a,b]=ps[Math.floor(r()*ps.length)];out.push({t:'pair',a,b});s=PURE.pair(s,a,b)}}}return null})()")
    need(mv, 'не нашли остановку')
    for m in mv:
        await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(500)
        if (await g.st())['card'] == 'dead': await g.act('goon'); await g.wait(200)
    await g.until("__tiles.card()==='stuck'", 3000, 'ходов нет'); acts = await g.ev("[...document.querySelectorAll('#g-card .btn')].map(b=>b.dataset.act)"); need(acts == ['undo', 'moreDo', 'shuffleDo'], str(acts))
    await g.act('moreDo'); await g.wait(400); need((await g.st())['cap'] == 3, 'место из карточки')

async def s_bad(b, e):
    '''испорченная запись: вопрос игроку, копия сохраняется'''
    g, _ = await opened(b, e, ls="{'tiles-main':'{\"v\":2,\"lvl\":5,','tiles-learn':{first:1}}")
    s = await g.st(); need(s['card'] == 'bad', str(s)); raw = await g.ls('tiles-main'); await g.act('fresh'); await g.wait(400); s = await g.st(); need(s['card'] is None, str(s))
    need(await g.ls('tiles-bad-main') == raw, 'копия не сохранена'); await g.reload(); need((await g.st())['card'] is None, 'снова вопрос'); await g.solve(); await g.won()

async def s_log(b, e):
    '''журнал: события расклада есть, пример не пишется, сетевых запросов нет'''
    g, c = await opened(b, e, q='?log'); net = []; g.p.on('request', lambda r: net.append(r.url))
    await g.solve(); await g.won(); await g.wait(1700); l = json.loads(await g.ls('tiles-log')); ev = [x['e'] for x in l]
    for n in ('board_start', 'pair_removed', 'board_win'): need(n in ev, 'нет ' + n)
    need(ev.count('board_win') == 1 and ev.count('pair_removed') == 6, str(ev)); await g.act('next'); await g.wait(600); n = len(json.loads(await g.ls('tiles-log')))
    await g.act('rules'); await g.act('try'); await g.wait(400); await g.solve(); await g.won(); await g.wait(1700); l2 = json.loads(await g.ls('tiles-log')); need(not [x for x in l2 if x['mode'] == 'train'], 'пример в журнале'); need(not [u for u in net if '/ws/' not in u], 'запросы: ' + str(net[:3]))
    await g.act('exit'); await g.wait(500); s = await g.st(); need(s['mode'] == 'main' and s['lvl'] == 2, str(s))

async def s_towers(b, e):
    '''№4: обе раздачи проходятся, вариант запоминается, буква видна в настройках'''
    for v, pairs in (('a', 0), ('b', 0)):
        g, _ = await opened(b, e, ls=LEARNT, q=f'?level=4&flags=v3:0&towers={v}'); need(json.loads(await g.ls('tiles-main'))['deck'] == ('level:4:pilot' if v == 'b' else 'level:4'), 'раздача')
        await g.act('settings'); await g.wait(200); need(v.upper() in (await g.text())[-12:], await g.text()); await g.act('close'); await g.solve(); await g.won()

STEP = 'PURE.solve(__tiles.state(),20000).moves'
async def but_last(g):
    ms = await g.ev(STEP)
    for m in ms[:-1]: await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a']))
    await g.wait(700); return ms[-1]
async def move(g):
    m = (await g.ev(STEP))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(600)
async def got(g): return len(json.loads(await g.ls('tiles-panno'))['got'])

async def s_goal(b, e):
    '''первая инструкция уходит с первой парой, даже если играть быстро; пустая полка без выбора подсказывает, что делать'''
    g, _ = await opened(b, e); m = await g.ev(STEP); await g.pair(m[0]['a'], m[0]['b']); await g.wait(700); t = await g.text('#g-tip'); need(t == '', 'цель осталась: ' + t)
    await g.click('rect.slot[data-cell="0"]'); await g.wait(100); need('Сначала выберите' in await g.text('#g-tip'), 'полка промолчала')
    await g.pair(m[1]['a'], m[1]['b']); await g.wait(200); need(await g.text('#g-tip') == '', 'подсказка о полке осталась')

async def s_promise(b, e):
    '''№4: урок полки после откладывания показывает то, что пообещал'''
    g, _ = await opened(b, e, ls="{'tiles-learn':{first:1,idle:1,level:4,selfPick:1}}", q='?level=4')
    for _ in range(20):
        ps = await g.ev('PURE.pairs(__tiles.state())')
        if not ps: break
        await g.pair(*ps[0]); await g.wait(500)
    await g.until("__tiles.tip()&&__tiles.tip().k==='shelf'", 5000, 'урок полки'); t = await g.text('#g-tip'); a = (await g.st())['tip']['ids'][0]
    if 'Откроется' in t:
        await g.shelf(a); await g.wait(300); s = await g.st(); need(s['tip'] and s['tip']['k'] == 'take', f'обещали «{t}», показали {s["tip"]}')

async def s_third(b, e):
    '''тупик для двух мест, который решается с третьим: карточка предлагает место, и партия проходится'''
    g, _ = await opened(b, e, ls=LEARNT, q='?level=4&flags=v3:0&towers=a')
    mv = await g.ev("(()=>{const r=PURE.rng(3);for(let k=0;k<600;k++){let s=__tiles.state();const out=[];while(!PURE.cleared(s)){const ps=PURE.pairs(s),os=s.shelf.length<2?s.tiles.map((t,i)=>i).filter(i=>PURE.open(s,i)&&!s.shelf.includes(i)):[];if(!ps.length&&!os.length)break;let m;if(ps.length&&(r()<.8||!os.length)){const p=ps[Math.floor(r()*ps.length)];m={t:'pair',a:p[0],b:p[1]}}else m={t:'shelf',a:os[Math.floor(r()*os.length)]};s=m.t==='pair'?PURE.pair(s,m.a,m.b):PURE.shelve(s,m.a);out.push(m);const v=PURE.solve(s,3000);if(v.status==='dead'&&!PURE.pairs(s).length&&s.shelf.length<2)return PURE.solve(PURE.widen(s),20000).moves?out:null}}return null})()")
    need(mv, 'не нашли тупик')
    for m in mv:
        if (await g.st())['card'] == 'dead': await g.act('goon'); await g.wait(200)
        await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(500)
    await g.until("__tiles.card()==='dead'", 3000, 'карточка тупика'); t = await g.text(); need('Третье место' in t and 'тупик' not in t, t)
    await g.act('moreDo'); await g.wait(500); need((await g.st())['cap'] == 3, 'место не открылось'); await g.solve(); await g.won()

async def s_panno(b, e):
    '''панно: испорченная дата не стирает узоры, сбой записи повторяется со следующим ходом'''
    g, _ = await opened(b, e, ls="{'tiles-learn':{first:1,level:9},'tiles-panno':'{\"v\":1,\"got\":[{\"m\":17,\"date\":\"2026-12-01\"},{\"m\":18,\"date\":\"2026-12-02\"},{\"m\":19,\"date\":\"2026-12-3\"}],\"days\":{}}'}", q='?level=1')
    need(await got(g) == 3, 'узоры потеряны'); need(await g.ls('tiles-bad-panno'), 'нет копии'); need('повреждена' in await g.text('#g-tip'), 'игроку не сказали: ' + await g.text('#g-tip')); await g.pair(*(await g.ev('PURE.pairs(__tiles.state())[0]'))); await g.wait(700); need('повреждена' not in await g.text('#g-tip'), 'сообщение пережило ход'); await g.solve(); await g.won(); need(await got(g) == 3, 'победа стёрла узоры')

async def s_double(b, e):
    '''двойное нажатие открывает карточку и не закрывает её; случайно ничего не делает'''
    for name in ('menu', 'shuffle', 'more'):
        g, _ = await opened(b, e, ls=LEARNT, q='?level=3'); q = await g.ev(f"({PT})('#g-frame [data-act=\"{name}\"]')"); await g.p.mouse.dblclick(*q); await g.wait(600); s = await g.st()
        need(s['card'], name + ': карточка закрылась'); need(s['cap'] == 2 and await g.ev('__tiles.state().shuffles') == 0, name + ': сработало само')

async def s_badmain(b, e):
    '''испорченная партия: ссылка на расклад её не затирает, новая партия начинается с достигнутого номера'''
    raw = "{'tiles-main':'{\"v\":2,\"lvl\":5,','tiles-learn':{first:1,level:3}}"
    g, _ = await opened(b, e, ls=raw, q='?level=3'); need((await g.st())['card'] == 'bad' and await g.ls('tiles-main') == '{"v":2,"lvl":5,', 'запись затёрта ссылкой')
    await g.act('fresh'); await g.wait(500); s = await g.st(); need(s['lvl'] == 3, 'начали с №' + str(s['lvl']))

async def s_train(b, e):
    '''пример из правил не учит игру: пояснения в партии ещё появятся'''
    g, _ = await opened(b, e, ls="{'tiles-learn':{first:1,level:2}}", q='?level=2'); await g.act('rules'); await g.act('try'); await g.wait(500); a = await g.ls('tiles-learn')
    i = await g.ev(f"__tiles.state().tiles.findIndex((t,i)=>!__tiles.state().gone[i]&&!PURE.open(__tiles.state(),i)&&({PT})('.tile[data-id=\"'+i+'\"]'))")
    if i >= 0: await g.tile(i); await g.wait(100)
    await g.solve(); await g.won(); need(await g.ls('tiles-learn') == a, 'пример изменил уроки: ' + await g.ls('tiles-learn'))

# ---- версия 2.0: карта, несколько полей, события (ТЗ 2.0, 15.1 и 15.2)
FACES = "JSON.stringify([__tiles.cur().deck,__tiles.state().form,__tiles.state().tiles.map(t=>t.face)])"
PART = "(__tiles.cur().multi?__tiles.cur().multi.i:-1)"
WINDOWS = [(320, 568, 1), (360, 640, 1), (375, 667, 1), (390, 844, 1), (430, 932, 1), (844, 390, 1), (1280, 720, 0), (1440, 900, 0)]
async def s_windows(b, e):
    """T-A2: уровень на 144 плитки на каждом контрольном окне: плитка не уже 40, общее число плиток одно; на 320×568 и на боку — запасной вариант"""
    n = await b.new_page(); await n.goto(BASE); big = await n.evaluate("[...Array(53)].map((_,i)=>i+8).filter(n=>{const v=PURE.mapLevel(n).variants;return v.length===2&&v[0].parts===1&&v[1].parts>1&&PURE.dealParts(n,v[0].form)[0].faces.length===144})"); await n.close()
    need(big, 'в карте нет уровня на 144 плитки')
    async def one(w, h, ph):
        g, c = await opened(b, e, w, h, q=f'?level={big[0]}', ls=LEARNT, has_touch=bool(ph), is_mobile=bool(ph))
        r = await g.ev("({T:__tiles.view().T,k:__tiles.cur().multi?__tiles.cur().multi.list.map(q=>q.faces.length):[__tiles.state().tiles.length],s:document.documentElement.scrollWidth-innerWidth})"); await c.close()
        need(r['T'] >= 40 and sum(r['k']) == 144, f'{w}×{h}: {r}'); need((len(r['k']) > 1) == ((w, h) in [(320, 568), (844, 390)]), f'{w}×{h}: не тот вариант {r}')
    await asyncio.gather(*[one(*q) for q in WINDOWS])
async def s_parts(b, e):
    """T-A3, T-A4: три поля; закрыть посреди перехода и на втором поле, «Заново» только второе, победа одна"""
    g, c = await opened(b, e, 390, 844, q='?level=60', ls=PANNO(1, 0)); need(await g.ev(PART) == 0 and '1/3' in await g.text('#g-frame'), 'нет «1/3»: ' + await g.text('#g-frame'))
    need('На полке одно место' in await g.text('#g-tip') and (await g.st())['cap'] == 1, 'не сказано про одно место'); await g.solve(); await g.until("!!document.querySelector('.pass')", what='переход'); need('Поле 2 из 3' in await g.text('#g-fx'), 'нет «Поле 2 из 3»')
    need((await g.st())['card'] is None, 'карточка между полями'); need(json.loads(await g.ls('tiles-main'))['multi']['i'] == 1, 'в записи не второе поле')
    await g.reload(); need(await g.ev(PART) == 1 and await g.ev('__tiles.state().gone.every(x=>!x)'), 'после закрытия посреди перехода не второе поле')
    f0 = await g.ev(FACES)
    for _ in range(4): await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]'))
    i = await g.ev("__tiles.state().tiles.findIndex((t,i)=>!__tiles.state().gone[i]&&PURE.open(__tiles.state(),i)&&!PURE.pairs(__tiles.state()).flat().includes(i))"); await g.shelf(i); a = await g.ev('JSON.stringify([PURE.moves(__tiles.state()),__tiles.state().shelf])')
    await g.p.set_viewport_size({'width': 844, 'height': 390}); await g.reload()
    need(await g.ev(PART) == 1 and await g.ev('JSON.stringify([PURE.moves(__tiles.state()),__tiles.state().shelf])') == a and await g.ev(FACES) == f0, 'второе поле не восстановилось при другом окне')
    await g.act('undo'); await g.wait(350); need(await g.ev('__tiles.state().shelf.length') == 0, 'отмена не работает после открытия')
    await g.act('menu'); t = await g.text(); need('Начать поле заново' in t and 'Начать с первого поля' in t, 'в настройках нет двух кнопок: ' + t)
    await g.act('restart'); await g.wait(800); need('Точно' in await g.text(), 'нет второго шага'); await g.act('restart'); await g.wait(500)
    need(await g.ev(PART) == 1 and await g.ev('__tiles.state().prev===null') and await g.ev(FACES) == f0 and await g.ev('__tiles.cur().multi.res.length') == 1, '«Заново» задело не только второе поле')
    await g.solve(); await g.until(PART + '===2', what='третье поле'); await g.wait(400); await g.solve(); await g.won(); t = await g.text(); need('3 поля' in t and ('Печать мастера' in t or 'Новых наград' in t) and 'Испытание ×2' in t, 'карточка: ' + t)
    need(json.loads(await g.ls('tiles-progress'))['hard'].get('60'), 'печать не записана'); need(len(json.loads(await g.ls('tiles-panno'))['got']) == 1, 'узоров не один')
    last = await g.ev('__tiles.cur().sil'); await g.act('next'); await g.wait(600); s = await g.st(); need(s['lvl'] == 61 and s['card'] is None and await g.ev('__tiles.cur().sil') != last, 'T-B6: №61 ' + str(s))
async def s_allagain(b, e):
    """перезапуск всего расклада из настроек: снова первое поле, те же раздачи; одного нажатия мало"""
    g, _ = await opened(b, e, 390, 844, q='?level=12', ls=LEARNT); f0 = await g.ev(FACES); await g.solve(); await g.until(PART + '===1', what='второе поле'); await g.wait(400)
    await g.act('menu'); await g.act('restartAll'); await g.wait(800); need(await g.ev(PART) == 1, 'хватило одного нажатия'); await g.act('restartAll'); await g.wait(400); need(await g.ev(PART) == 0 and await g.ev(FACES) == f0 and (await g.st())['card'] is None, 'расклад не начался с первого поля')
async def s_skip(b, e):
    """нажатие во время перехода раздаёт поле сразу и ничего лишнего не делает; поворот посреди перехода цел"""
    g, _ = await opened(b, e, 390, 844, q='?level=12', ls=LEARNT); await g.solve(); await g.until("!!document.querySelector('.pass')", what='переход'); await g.p.set_viewport_size({'width': 844, 'height': 390}); await g.wait(120)
    need(await g.ev("!!document.querySelector('.pass')"), 'надпись пропала при повороте'); await g.p.mouse.click(420, 200); await g.wait(120); s = await g.st(); need(await g.ev(PART) == 1 and s['card'] is None and await g.ev('__tiles.state().prev===null') and s['shelf'] == [], 'нажатие в переходе: ' + str(s))
    await g.wait(1300); need(await g.ev(PART) == 1 and await g.ev('__tiles.state().prev===null'), 'поле раздалось второй раз')
async def s_hard(b, e):
    """T-B4: на карточке №9 сказано про трудный расклад, №10 с меткой и печатью, №11 без метки"""
    g, _ = await opened(b, e, q='?level=9', ls=LEARNT); need(not await g.ev("!!document.querySelector('.hard-i')"), 'метка на №9'); await g.solve(); await g.won(); need('Следующий расклад трудный' in await g.text(), 'карточка №9: ' + await g.text())
    await g.act('next'); await g.wait(700); need(await g.ev("!!document.querySelector('#g-frame [aria-label=\"Трудный расклад\"]')") and 'печать мастера' in await g.text('#g-tip'), 'нет метки на №10'); await g.solve(); await g.won(); t = await g.text(); need('Печать мастера' in t and 'Следующий расклад' not in t, 'карточка №10: ' + t)
    await g.act('next'); await g.wait(700); need(not await g.ev("!!document.querySelector('#g-frame [aria-label=\"Трудный расклад\"]')") and 'трудный' not in (await g.text('#g-tip')).lower(), 'метка на №11'); need([await g.ev(f'PURE.mapLevel({n}).hard') for n in range(9, 17)] == [False, True, False, False, False, False, True, False], 'трудные не на №10 и №15')
async def s_oldmap(b, e):
    """T-A7: партия №9 по старой схеме открывается как была, после победы — №10 новой карты"""
    old = "(()=>{const s0=PURE.start(PURE.dealMain(9,'base')),p=PURE.pairs(s0)[0];return JSON.stringify({...PURE.packGame({mode:'main',id:'old9',deck:'level:9',sil:3,lvl:9,ms:1000},PURE.pair(s0,...p)),rev:3})})()"
    n = await b.new_page(); await n.goto(BASE); raw = await n.evaluate(old); await n.close()
    g, _ = await opened(b, e, ls="{'tiles-learn':{first:1,idle:1,other:1,top:1,side:1,level:9},'tiles-main':" + json.dumps(raw) + "}"); s = await g.st(); need(s['lvl'] == 9 and await g.ev('__tiles.cur().deck') == 'level:9' and await g.ev('PURE.moves(__tiles.state()).length') == 1, 'старая партия: ' + str(s))
    await g.solve(); await g.won(); await g.act('next'); await g.wait(700); need((await g.st())['lvl'] == 10 and (await g.ev('__tiles.cur().deck')).startswith('m3:'), 'после старого №9 не новая карта')
async def s_turn(b, e):
    """T-B5: поворот и перезагрузка посреди уровня раздачу не меняют"""
    for n in (8, 17):
        g, c = await opened(b, e, 390, 844, q=f'?level={n}', ls=LEARNT); f0 = await g.ev(FACES); await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]'))
        for w, h in ((844, 390), (320, 568), (1280, 720)): await g.p.set_viewport_size({'width': w, 'height': h}); await g.wait(150); await g.reload(); need(await g.ev(FACES) == f0 and await g.ev('PURE.moves(__tiles.state()).length') == 1, f'№{n} {w}×{h}: раздача сменилась')
        await c.close()
async def s_flags(b, e):
    """выключенная версия 3: №8 по карте 2.0, прежнее меню; начатый большой расклад доигрывается, печать цела"""
    g, c = await opened(b, e, q='?level=8&flags=v3:0', ls=LEARNT); need((await g.ev('__tiles.cur().deck')).startswith('m2:') and await g.ev("!!document.querySelector('#g-frame [data-act=settings]')") and 'Осталось' in await g.text('#g-frame'), await g.ev('__tiles.cur().deck')); await c.close()
    g, c = await opened(b, e, 390, 844, q='?level=12', ls=LEARNT[:-1] + ",'tiles-progress':{v:1,hard:{10:'2026-12-20'}}}"); d = await g.ev('__tiles.cur().deck'); await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]')); await g.p.goto(BASE + '?flags=v3:0'); await g.wait(400)
    need(await g.ev('__tiles.cur().deck') == d and await g.ev(PART) == 0 and '2026-12-20' in await g.ls('tiles-progress'), 'выключение задело партию или печать')
async def s_send(b, e):
    """события доходят до приёмника, без связи ждут в очереди и досылаются, без адреса никуда не уходят"""
    g, c = await opened(b, e, q='?level=1&sink=/collect%3Ffail'); uid = None; await g.solve(); await g.won(); await g.wait(300); q = json.loads(await g.ls('tiles-outbox') or '[]'); need(len(q) > 5, 'очередь пуста без связи'); uid = q[0]['u']
    await g.p.goto(BASE + '?sink=/collect'); await g.until("JSON.parse(localStorage.getItem('tiles-outbox')||'[]').length===0", what='очередь ушла'); got = [x for x in await g.ev("fetch('/collect').then(r=>r.json())") if x['u'] == uid]; kinds = {x['e'] for x in got}
    need({'first_open', 'session_start', 'board_start', 'pair_removed', 'board_win'} <= kinds, 'дошли не все: ' + str(kinds)); need({q[0]['id'], q[-1]['id']} <= {x['id'] for x in got}, 'очередь потеряна'); w = next(x for x in got if x['e'] == 'board_win')
    need(all(k in w for k in ('id', 'u', 't', 'd', 'v', 'map', 'run', 'mode', 'n', 'deck', 'form', 'size', 'ms', 'pairs', 'shelf', 'hints', 'undos', 'shuffles', 'tries', 'clean')), 'поля победы: ' + str(sorted(w))); need(sum(x['e'] == 'first_open' for x in got) == 1, 'first_open не один'); await c.close()
    c = await b.new_context(viewport={'width': 375, 'height': 812}); sent = []; c.on('request', lambda r: sent.append(r.url) if r.resource_type in ('fetch', 'xhr', 'ping', 'beacon') else None); g, _ = await opened(b, e, q='?level=1', ctx=c); await g.solve(); await g.won(); await g.wait(300); need(not sent and await g.ls('tiles-outbox') is None, 'без адреса что-то ушло: ' + str(sent[:2])); await g.wait(1500); need(not sent, 'без включённых предложений игра что-то запросила (MON-09): ' + str(sent[:2]))

ASKED = LEARNT.replace('level:9', 'level:9,askMore:1,askShuffle:1')
FULL = "{const f=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(window.__full&&k.startsWith('tiles-'))throw new DOMException('Quota','QuotaExceededError');return f.call(this,k,v)}}"
LAST = "(()=>{const m=PURE.solve(__tiles.state(),20000).moves,l=m.pop();__tiles.play(m);return [l.a,l.b]})()"
async def s_seal(b, e):
    """печать мастера при сбое записи: не теряется после «Попробовать ещё раз», нечитаемая запись печатей копируется"""
    g, _ = await opened(b, e, q='?level=10', ls=LEARNT[:-1] + ",'tiles-progress':'{oops'}", init=FULL); q = await g.ev(LAST); await g.wait(400); await g.ev('window.__full=1;0'); await g.pair(*q); await g.won()
    need(await g.ev("!!document.querySelector('#g-card [data-act=resave]')"), 'нет «Попробовать ещё раз»'); await g.ev('window.__full=0;0'); await g.act('resave'); await g.wait(200)
    need((json.loads(await g.ls('tiles-progress') or '{}').get('hard') or {}).get('10'), 'печать не записана: ' + str(await g.ls('tiles-progress'))); need(await g.ls('tiles-bad-progress') == '{oops', 'нет копии')
async def s_edge(b, e):
    """граница полей: события записаны, даже если закрыть сразу; место полки остаётся; двойное нажатие ничего не делает; шапка сразу о следующем поле"""
    g, c = await opened(b, e, 390, 844, q='?level=12&sink=/collect', ls=ASKED); await g.act('more'); await g.wait(300)
    if await g.ev('__tiles.card()'): await g.act('moreDo'); await g.wait(300)
    need((await g.st())['cap'] == 3, 'место не открылось'); q = await g.ev(LAST); await g.wait(400); await g.pair(*q); await g.p.reload(); await g.wait(500); s = await g.st(); need(await g.ev(PART) == 1 and s['cap'] == 3, 'после закрытия место полки пропало: ' + str(s))
    log = json.loads(await g.ls('tiles-log')); kinds = [x['e'] for x in log]; need(kinds.count('part_win') == 1 and kinds.count('part_start') == 1, 'события на границе: ' + str(kinds[-8:])); run = log[-1]['run']
    await g.act('menu'); await g.act('restart'); await g.wait(800)
    if await g.ev('__tiles.card()'): await g.act('restart'); await g.wait(400)
    need((await g.st())['cap'] == 3, 'после «Начать поле заново» место пропало'); await g.solve(); await g.won(); await g.wait(1700); log = json.loads(await g.ls('tiles-log')); w = [x for x in log if x['e'] == 'board_win']; st = [x for x in log if x['e'] == 'board_start']
    need(len(w) == 1 and len(st) == 1 and w[0]['run'] == st[0]['run'] and sum(x['e'] == 'part_win' for x in log) == 2, 'попытка победы не та, что начата'); await c.close()
    g, c = await opened(b, e, 390, 844, q='?level=12', ls=ASKED); await g.solve(); await g.until("!!document.querySelector('.pass')", what='переход')
    t = await g.text('#g-frame'); need('2/2' in t and '0 пар' not in t.replace('30 пар', '').replace('20 пар', ''), 'шапка в паузе: ' + t); need(await g.ev("[...document.querySelectorAll('.day')].every(x=>getComputedStyle(x).display==='none')"), 'в паузе видна строка узора')
    q = await g.ev(f"({PT})('#g-frame [data-act=\"shuffle\"]')"); await g.p.mouse.dblclick(*q); await g.wait(500); s = await g.st(); need(await g.ev(PART) == 1 and await g.ev('__tiles.state().shuffles') == 0 and s['card'] is None, 'двойное нажатие в паузе сработало: ' + str(s))
async def s_calmhead(b, e):
    """меньше движения: подсказка об открывшихся плитках не закрывает шапку; корона объясняется три раза"""
    g, _ = await opened(b, e, 390, 844, q='?level=37', ls=LEARNT, reduced_motion='reduce')
    for _ in range(6):
        await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]')); await g.wait(200); need(not await g.ev("document.querySelector('#stage,.stage')?.classList.contains('tip-over')||!!document.querySelector('#g-tip .over')"), 'подсказка закрыла шапку: ' + await g.text('#g-tip'))
    for i, n in enumerate((10, 15, 20, 25)):
        await g.p.goto(BASE + f'?level={n}'); await g.wait(400); need(('Трудный расклад' in await g.text('#g-tip')) == (i < 3), f'№{n}: подсказка о короне, показ {i + 1}'); need(await g.ev("!!document.querySelector('.hard-i')"), f'№{n}: нет короны')
async def s_cut(b, e):
    """испорченный список полей: сказано игроку, печати за одно поле нет"""
    raw = "(()=>{const L=PURE.dealParts(60,'tall'),o=PURE.packGame({mode:'main',id:'q1',deck:L[0].deck,sil:L[0].sil,lvl:60,ms:1,multi:{i:0,list:L,res:[]}},PURE.startPart(L[0]));o.rev=3;o.multi=JSON.parse(JSON.stringify(o.multi));o.multi.list[2].faces[0]=99;return JSON.stringify(o)})()"
    n = await b.new_page(); await n.goto(BASE); raw = await n.evaluate(raw); await n.close(); g, _ = await opened(b, e, 390, 844, ls=LEARNT[:-1] + ",'tiles-main':" + json.dumps(raw) + "}")
    need('не прочитались' in await g.text('#g-tip'), 'не сказано: ' + await g.text('#g-tip')); await g.solve(); await g.won(); t = await g.text(); p = json.loads(await g.ls('tiles-progress')); need('Печать мастера' not in t and 'Счёт' not in t and not p['hard'] and p['best']['60']['p'] == 0 and p['best']['60']['s'] == 1, 'печать или рекорд за одно поле')

async def slot3(g):
    await g.act('more'); await g.wait(300)
    if await g.ev('__tiles.card()'): await g.act('moreDo'); await g.wait(300)
    need((await g.st())['cap'] == 3, 'место не открылось')
async def s_crown(b, e):
    """подсказка о короне говорит о печати целиком во всех окнах; текст не заходит на значок"""
    for w, h in ((320, 568), (360, 640), (375, 667), (390, 664), (390, 844), (667, 375), (844, 390), (1280, 720)):
        for lang in ('ru', 'en'):
            for n in (10, 20, 50):
                g, c = await opened(b, e, w, h, q=f'?level={n}&lang={lang}', ls=LEARNT, has_touch=w < 900, is_mobile=w < 900); t = await g.text('#g-tip')
                need({10: {'ru': 'печать мастера', 'en': 'master seal'}, 20: {'ru': 'печать мастера', 'en': 'master seal'}, 50: {'ru': 'одно место', 'en': 'one slot'}}[n][lang] in t, f'{w}×{h} {lang} №{n}: подсказка обрезана: {t}')
                hit = await g.ev("(()=>{const i=document.querySelector('#g-tip .hard-i');if(!i)return 0;const a=i.getBoundingClientRect();return [...document.querySelectorAll('#g-tip text')].filter(q=>{const b=q.getBoundingClientRect();return b.left<a.right-1&&b.right>a.left+1&&b.top<a.bottom&&b.bottom>a.top}).length})()")
                need(hit == 0, f'{w}×{h} {lang} №{n}: текст на короне'); await c.close()
async def s_slot(b, e):
    """третье место: в итоге победы одно открытие на весь расклад; «Начать поле заново» его не отнимает"""
    g, _ = await opened(b, e, 390, 844, q='?level=24&sink=/collect', ls=ASKED); await slot3(g)
    for i in (1,):
        await g.solve(); await g.until(f"{PART}==={i}&&!document.querySelector('.pass')", what=f'поле {i + 1}'); await g.wait(400)
    await g.solve(); await g.won(); log = json.loads(await g.ls('tiles-log')); need([x['slot'] for x in log if x['e'] == 'part_win'] == [1, 0] and [x['slot'] for x in log if x['e'] == 'board_win'] == [1], 'место посчитано: ' + str([(x['e'], x['slot']) for x in log if 'slot' in x]))
    g, _ = await opened(b, e, 390, 844, q='?level=12', ls=ASKED); await g.solve(); await g.until(f"{PART}===1&&!document.querySelector('.pass')", what='поле 2'); await g.wait(400); await slot3(g)
    await g.act('menu'); await g.act('restart'); await g.wait(800)
    if await g.ev('__tiles.card()'): await g.act('restart'); await g.wait(400)
    s = await g.st(); need(s['card'] is None and await g.ev(PART) == 1 and s['cap'] == 3, 'место, открытое на поле 2, пропало: ' + str(s))
async def s_pause(b, e):
    """пауза: Enter дважды не нажимает кнопку нового поля; перевод часов назад не блокирует плитки"""
    g, _ = await opened(b, e, 390, 844, q='?level=12', ls=ASKED); await g.solve(); await g.until("!!document.querySelector('.pass')", what='переход')
    await g.ev("document.querySelector('#g-frame [data-act=shuffle]').focus()"); await g.p.keyboard.press('Enter'); await g.p.keyboard.press('Enter'); await g.wait(200); need(await g.ev('__tiles.state().shuffles') == 0 and await g.ev(PART) == 1, 'второй Enter перемешал поле')
    g, _ = await opened(b, e, 390, 844, q='?level=12', ls=ASKED); await g.solve(); await g.until("!!document.querySelector('.pass')", what='переход'); await g.p.mouse.click(195, 400); await g.ev('window.name="-3600000";0'); await g.wait(450)
    await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]'))
async def s_seal2(b, e):
    """печать: своё сообщение, награда в журнале одна, нечитаемая запись не затирается, пока нет копии"""
    # не пишется только печать
    one = "{const f=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(sessionStorage.block&&(k==='tiles-progress'||k==='tiles-bad-progress'))throw new DOMException('Quota','QuotaExceededError');return f.call(this,k,v)}}"
    g, _ = await opened(b, e, q='?level=10&sink=/collect', ls=LEARNT[:-1] + ",'tiles-progress':'{oops'}", init=one)
    need(await g.ls('tiles-bad-progress') == '{oops', 'копия не сделана при открытии'); await g.ev("localStorage.setItem('tiles-progress','{oops');localStorage.removeItem('tiles-bad-progress');sessionStorage.block=1;0"); await g.reload(); await g.solve(); await g.won(); need(await g.ls('tiles-progress') == '{oops', 'нечитаемая запись затёрта без копии')
    await g.goto(BASE + '?sink=/collect', 600); await g.until("!!__tiles.card()", what='карточка после перезагрузки'); log = json.loads(await g.ls('tiles-log')); need(sum(x['e'] == 'reward_granted' and x['kind'] == 'master' for x in log) == 1 and sum(x['e'] == 'score' for x in log) == 1, 'награда записана не один раз'); t = await g.text('#g-tip'); need('панно' not in t, 'сказано не о том: ' + t)
    await g.ev("delete sessionStorage.block;0"); await g.act('resave'); await g.wait(200); need(await g.ls('tiles-bad-progress') == '{oops' and '10' in json.loads(await g.ls('tiles-progress'))['hard'], 'после повтора нет копии или печати')
async def s_cutagain(b, e):
    """из непрочитанного расклада «Начать заново» раздаёт весь расклад с короной"""
    raw = "(()=>{const L=PURE.dealParts(60,'tall'),o=PURE.packGame({mode:'main',id:'q1',deck:L[0].deck,sil:L[0].sil,lvl:60,ms:1,multi:{i:0,list:L,res:[]}},PURE.startPart(L[0]));o.rev=3;o.multi=null;return JSON.stringify(o)})()"
    n = await b.new_page(); await n.goto(BASE); raw = await n.evaluate(raw); await n.close(); g, _ = await opened(b, e, 390, 844, ls=LEARNT[:-1] + ",'tiles-main':" + json.dumps(raw) + "}")
    need('не прочитались' in await g.text('#g-tip'), 'не сказано'); await g.act('menu'); await g.act('restart'); await g.wait(800)
    if await g.ev('__tiles.card()'): await g.act('restart'); await g.wait(400)
    need(await g.ev('__tiles.cur().multi.list.length') == 3 and await g.ev("!!document.querySelector('.hard-i')") and (await g.st())['lvl'] == 60, 'расклад не раздан целиком')

# ---- версия 3.0-А: счёт, звёзды, повтор, «Путь» и «Награды» (ТЗ 3.0, раздел 16)
BEST = "(()=>{const best={},hard={10:'2026-12-20',15:'2026-12-21'};for(let i=1;i<%d;i++)best[i]={p:400+i,s:1+i%%3,t:60+i,d:'2026-12-20',h:0};return {'tiles-learn':{first:1,idle:1,other:1,top:1,side:1,level:9,askMore:1,askShuffle:1,hardSeen:3,hardOne:2,hardTwo:2,series:1},'tiles-progress':{v:2,hard,best,pts:0,days:0,day:null,marks:{first:'2026-12-01'},fresh:0,last:{}}}})()"
async def whole(g):
    for _ in range(4):
        await g.solve(); m = await g.ev("(()=>{const m=__tiles.cur().multi;return m?[m.i,m.list.length]:[0,1]})()")
        if m[0] == m[1] - 1: break
        await g.until(f"{PART}==={m[0] + 1}&&!document.querySelector('.pass')", what='следующее поле'); await g.wait(400)
    await g.won()
async def prog(g): return json.loads(await g.ls('tiles-progress'))
async def s_advice(b, e):
    '''T-04: на №11 без пар совет про полку за 30 секунд не появляется, кнопка «Подсказка» его даёт и прерывает серию'''
    g, _ = await opened(b, e, 1280, 720, q='?level=11&sink=/collect', ls=LEARNT)
    for _ in range(40):
        ps = await g.ev('PURE.pairs(__tiles.state())')
        if not ps: break
        await g.pair(*ps[0]); await g.wait(90)
    need(not await g.ev('PURE.pairs(__tiles.state()).length') and await g.ev('__tiles.state().gone.some(x=>!x)'), 'не дошли до поля без пар')
    if (await g.st())['card'] == 'dead': await g.act('goon')
    for _ in range(10): await g.wait(3000); s = await g.st(); need(not s['tip'], 'совет появился сам: ' + str(s['tip']))
    await g.act('hint'); await g.wait(200); s = await g.st(); need(s['tip'] and s['tip']['k'] in ('shelf', 'hint'), 'кнопка не дала совет: ' + str(s)); need(await g.ev('__tiles.state().run') == 0, 'подсказка не прервала серию')
    await g.wait(1700); log = json.loads(await g.ls('tiles-log')); need([x['by'] for x in log if x['e'] == 'advice_shown'] == ['button'], 'событие совета: ' + str(log[-3:]))
async def s_series(b, e):
    '''T-06: отмена возвращает счёт и серию, повтор хода даёт столько же; сигнал о серии даётся один раз; в шапке длина и «+10» без множителя'''
    g, _ = await opened(b, e, 390, 844, q='?level=8', ls=LEARNT); P2 = "(()=>{const s=__tiles.state(),v=PURE.pairs(s),F=PURE.FAMILY,f=p=>F[s.tiles[p[0]].face];for(const a of v)for(const b of PURE.pairs(PURE.pair(s,...a)))if(f(a)===f(b))return [a,b];return null})()"
    q = await g.ev(P2)
    for _ in range(20):
        if q: break
        m = (await g.ev('PURE.solve(__tiles.state(),20000).moves'))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(500); q = await g.ev(P2)
    need(q, 'нет двух пар одной семьи'); await g.pair(*q[0]); await g.wait(500); need(json.loads(await g.ls('tiles-learn')).get('series') == 1, 'сигнала о серии не было'); stat = "document.querySelector('#g-frame .stat').textContent"; r0 = await g.ev('__tiles.state().run'); a = await g.ev(stat); await g.pair(*q[1]); await g.wait(500); c = await g.ev(stat); n = await g.ev('[__tiles.state().ser,__tiles.state().run]')
    need(f'{r0 + 1} +10' in c and '×' not in c and n[1] == r0 + 1, f'серия не видна: {c} {n}'); await g.act('undo'); await g.wait(500); need(await g.ev(stat) == a, 'отмена не вернула счёт: ' + await g.ev(stat)); await g.pair(*q[1]); await g.wait(500)
    need(await g.ev(stat) == c and await g.ev('[__tiles.state().ser,__tiles.state().run]') == n and await g.text('#g-tip') == '', 'повтор хода посчитан иначе')
async def s_time(b, e):
    '''T-07: минута в свёрнутой вкладке в счёт не идёт; простой дольше 30 секунд тоже; часы показываются по настройке'''
    g, _ = await opened(b, e, 390, 844, q='?level=8', ls=LEARNT); need(not await g.ev("!!document.querySelector('.clock')"), 'часы видны без спроса'); await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]')); await g.wait(500); ms = await g.ev('__tiles.cur().ms')
    hide = "h=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>h});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>h?'hidden':'visible'});document.dispatchEvent(new Event('visibilitychange'))}"
    await g.p.evaluate(hide, True); await g.ev("window.name=String(+(window.name||0)+60000);0"); await g.p.evaluate(hide, False); await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]')); await g.wait(300); d = await g.ev('__tiles.cur().ms') - ms; need(d < 5000, f'свёрнутая вкладка посчитана: {d} мс')
    ms += d; await g.ev("window.name=String(+(window.name||0)+300000);0"); await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]')); await g.wait(300); d = await g.ev('__tiles.cur().ms') - ms; need(d <= 31000, f'простой посчитан: {d} мс')
    await g.act('settings'); await g.act('time'); await g.act('close'); await g.wait(200); need(':' in await g.ev("document.querySelector('.clock').textContent"), 'часы не включились'); await g.reload(); need(await g.ev("!!document.querySelector('.clock')"), 'настройка не запомнилась')
async def s_replay(b, e):
    '''T-08, B-09: повтор из «Пути» и с карточки победы: печать одна, рекорд растёт только при лучшем счёте, обычная игра стоит на своём ходу'''
    g, _ = await opened(b, e, 390, 844, q='?level=18&sink=/collect', ls=BEST % 18); await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]')); await g.wait(500); m0 = json.loads(await g.ls('tiles-main'))['moves']; p0 = await prog(g)
    await g.act('path'); await g.wait(450); await g.p.click('#scr [data-n="10"]'); await g.wait(600); s = await g.st(); need(s['mode'] == 'again' and '№10' in await g.text('#g-frame'), 'повтор не открылся: ' + str(s))
    await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]')); await g.wait(500); await g.reload(); need((await g.st())['mode'] == 'again' and await g.ev('PURE.moves(__tiles.state()).length') == 1, 'повтор не пережил перезагрузку')
    await g.act('exit'); await g.wait(500); s = await g.st(); need(s['mode'] == 'main' and s['lvl'] == 18 and json.loads(await g.ls('tiles-main'))['moves'] == m0, 'обычная игра сдвинулась: ' + str(s))
    await g.act('path'); await g.wait(450); await g.p.click('#scr [data-n="10"]'); await g.wait(600); need(await g.ev('PURE.moves(__tiles.state()).length') == 1, 'начатый повтор не продолжился')
    f0 = await g.ev(FACES); await whole(g); t = await g.text(); p = await prog(g); need('Печать мастера' not in t and p['hard'] == p0['hard'] and 'Новый рекорд' in t and p['best']['10']['p'] > p0['best']['10']['p'] and 'К раскладу №18' in t, 'карточка повтора: ' + t)
    r = p['best']['10']; pts = p['pts']; await g.reload(); need((await g.st())['mode'] == 'main', 'после разобранного повтора не обычная игра')
    # повтор хуже рекорда ничего не меняет: подсказка и перемешивание
    await g.act('path'); await g.wait(450); await g.p.click('#scr [data-n="10"]'); await g.wait(600); await g.act('hint'); await g.wait(200); await g.act('shuffle'); await g.wait(500)
    if await g.ev('__tiles.card()'): await g.act('shuffleDo'); await g.wait(500)
    await whole(g); p = await prog(g); q = p['last']['again']['sc']['total']; need(p['best']['10']['p'] == max(r['p'], q) and p['pts'] == pts, f'повтор на {q} при рекорде {r["p"]} посчитан неверно: ' + str(p['best']['10'])); await g.act('repeat'); await g.wait(600); s = await g.st(); need(s['mode'] == 'again' and s['card'] is None and await g.ev('PURE.moves(__tiles.state()).length') == 0, '«Повторить» не начало заново')
    await g.act('exit'); await g.wait(500); need((await g.st())['lvl'] == 18 and (await g.st())['mode'] == 'main', 'не вернулись'); await g.wait(1700); log = json.loads(await g.ls('tiles-log')); need(sum(x['e'] == 'replay_start' for x in log) == 4 and not [x for x in log if x['e'] == 'reward_granted' and x['kind'] == 'master'], 'события повтора')
async def s_again3(b, e):
    '''повтор из трёх полей: третье поле без хода не теряется, продолжение не новая попытка, пример из правил возвращает в повтор, в шапке и меню сказано, что это повтор'''
    g, _ = await opened(b, e, 390, 844, q='?level=52&sink=/collect', ls=BEST % 52); await g.act('path'); await g.wait(450); await g.p.click('#scr [data-n="50"]'); await g.wait(600); need('Повтор' in await g.text('#g-frame'), 'повтор не назван: ' + await g.text('#g-frame'))
    for i in range(2): await g.ev("__tiles.play(PURE.solve(__tiles.state(),200000).moves)"); await g.until(f"__tiles.cur().multi.i==={i + 1}&&!PURE.cleared(__tiles.state())", 6000, f'поле {i + 2}'); await g.wait(1500)
    await g.act('menu'); t = await g.text(); need('К раскладу №52' in t and 'Продолжить повтор' in t and 'Домой' in t, 'меню повтора: ' + t); await g.act('exit'); await g.wait(600); need((await g.st())['mode'] == 'main', 'из меню не вышли')
    await g.act('path'); await g.wait(450); await g.p.click('#scr [data-n="50"]'); await g.wait(700); need(await g.ev('__tiles.cur().multi.i') == 2, 'третье поле потеряно'); need(json.loads(await g.ls('tiles-learn'))['triesAgain'] == '50:1', 'продолжение посчитано попыткой')
    await g.act('rules'); await g.act('try'); await g.wait(600); await g.act('exit'); await g.wait(600); s = await g.st(); need(s['mode'] == 'again' and await g.ev('__tiles.cur().multi.i') == 2, 'из примера попали не в повтор: ' + str(s))
    for w, h in ((320, 484), (360, 520), (568, 300)): await g.p.set_viewport_size({'width': w, 'height': h}); await g.wait(400); await g.act('menu'); await g.wait(800); r = await g.ev("(()=>{const r=document.querySelector('#g-card .card-g').getBoundingClientRect(),q=[...document.querySelectorAll('#g-card .card-bg,#g-card rect')].slice(1).map(e=>e.getBoundingClientRect()).filter(r=>r.width<innerWidth-2);return [Math.min(...q.map(r=>r.top)),innerHeight-Math.max(...q.map(r=>r.bottom)),Math.min(...[...document.querySelectorAll('#g-card .btn .b-face')].map(e=>e.getBoundingClientRect().height))]})()"); need(r[0] >= 0 and r[1] >= 0 and r[2] >= 43.9, f'меню повтора {w}×{h}: {r}'); await g.act('close'); await g.wait(200)
    await g.p.set_viewport_size({'width': 390, 'height': 844}); await g.wait(400); await g.act('rules'); await g.act('try'); await g.wait(600); await g.act('path'); await g.wait(450); await g.p.click('#scr .now'); await g.wait(700); s = await g.st(); need(s['mode'] == 'main' and s['lvl'] == 52, '«Сейчас» ведёт не к обычному раскладу: ' + str(s))
async def s_oldtab(b, e):
    '''вкладка с прежней сборкой отложила запись версии 2 и начала свою: рекорды, знаки и печати возвращаются'''
    g, _ = await opened(b, e, q='?level=21', ls=BEST % 21); p0 = await prog(g)
    await g.ev("localStorage.setItem('tiles-bad-progress',localStorage.getItem('tiles-progress'));localStorage.setItem('tiles-progress',JSON.stringify({v:1,hard:{20:'2026-12-23'}}))"); await g.reload()
    await g.ev("__tiles.openScreen('awards')"); await g.ev("__tiles.closeScreen()"); await whole(g); p = await prog(g)
    need(p['v'] == 3 and set(p['hard']) == {'10', '15', '20'} and all(p['best'][n] == r for n, r in p0['best'].items()) and set(p0['marks']) <= set(p['marks']), 'пропало: ' + str(p)[:300])
async def s_back3(b, e):
    '''страница проснулась позже чужой победы и не слышала о ней (кнопка «Назад», замороженная вкладка): новые рекорды и печати не затёрты'''
    deaf = "{const f=window.addEventListener;window.addEventListener=function(t,...a){if(t!=='storage'||!window.name.includes('deaf'))return f.call(this,t,...a)}};"
    g, c = await opened(b, e, 390, 844, q='?level=20', ls=BEST % 20, init="if(!sessionStorage.nm){sessionStorage.nm=1;window.name='deaf'};" + deaf)
    q, _ = await opened(b, e, 390, 844, ctx=c); await whole(q); await q.act('next'); await q.wait(500); p0 = await prog(q); need('20' in p0['hard'] and p0['best']['20']['p'] > 0, 'нет победы')
    await g.ev("document.dispatchEvent(new Event('visibilitychange'))"); await g.wait(500); need((await g.st())['lvl'] == 21, 'вкладка не догнала'); p = await prog(g); need(p['best'] == p0['best'] and p['hard'] == p0['hard'] and p['marks'] == p0['marks'], 'затёрто: ' + str(p['best'].get('20')))
async def s_keys3(b, e):
    """с клавиатуры: Enter открывает мастерскую, из неё «Уровни» и «Награды»; Tab не уходит под экран; Esc возвращает на шаг назад, а из мастерской — в расклад"""
    g, _ = await opened(b, e, 1280, 800, q='?level=5', ls=BEST % 5); IN = "document.getElementById('scr').contains(document.activeElement)"
    await g.p.keyboard.press('Tab'); await g.ev("document.querySelector('#g-frame [data-act=home]').focus()"); await g.p.keyboard.press('Enter'); await g.wait(450); need(await g.scr() == 'home' and await g.ev("document.activeElement.dataset.scr") == 'play', 'Enter не открыл мастерскую с фокусом на «Играть»')
    for kind in ('path', 'awards'):
        await g.ev(f"document.querySelector('#scr [data-scr={kind}]').focus()"); await g.p.keyboard.press('Enter'); await g.wait(450); need(await g.scr() == kind, kind + ': экран не открылся')
        await g.ev("document.querySelector('#scr .scr-b').focus();const x=new KeyboardEvent('keydown',{key:'Enter',repeat:true,bubbles:true,cancelable:true});window.__pd=!document.activeElement.dispatchEvent(x);0"); need(await g.ev('__pd'), kind + ': удержанный Enter нажимает на стрелку')
        for k in ('Shift+Tab', 'Tab', 'Tab'): await g.p.keyboard.press(k); need(await g.ev(IN), kind + ': фокус ушёл под экран')
        await g.p.keyboard.press('Escape'); await g.wait(450); need(await g.scr() == 'home' and await g.ev(IN), kind + ': Esc не вернул в мастерскую')
    await g.p.keyboard.press('Escape'); await g.wait(200); need(await g.ev("document.getElementById('scr').hidden") and await g.ev("document.activeElement.dataset.act") == 'home', 'Esc не закрыл мастерскую или фокус не вернулся на «Домой»')
HEAD = """()=>{const q=s=>[...document.querySelectorAll(s)],box=e=>e.getBoundingClientRect(),hit=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5,bad=[];
 const tx=q('#g-frame text').filter(t=>box(t).width&&!t.closest('[data-act]')&&!t.matches('.cap-l,.cap-m')),btn=['home','menu'].map(a=>document.querySelector('#g-frame [data-act="'+a+'"]'));
 for(const t of tx){const r=box(t);if(r.left<-.5||r.right>innerWidth+.5||r.top<-.5||r.bottom>innerHeight+.5)bad.push('за краем: '+t.textContent);if(+t.getAttribute('font-size')<14)bad.push('мелко: '+t.textContent);
  for(const b of btn)if(b&&hit(r,box(b.querySelector('circle,rect,.b-face')||b)))bad.push('текст на кнопке: '+t.textContent);for(const o of q('.tile .t-face,#g-frame rect.slot'))if(hit(r,box(o))){bad.push('текст на поле или полке: '+t.textContent);break}}
 btn.forEach((b,i)=>{if(!b)return bad.push('нет кнопки '+['Домой','Пауза'][i]);const r=box(b.querySelector('circle,rect,.b-face')||b);if(r.width<43.5||r.height<43.5)bad.push('кнопка меньше 44')});
 return {t:tx.map(t=>t.textContent.replace(/\\u00a0/g,' ')),acts:q('#g-frame [data-act]').map(b=>b.dataset.act).filter((a,i,l)=>l.indexOf(a)===i),links:q('#g-frame .day, #g-frame [data-act=path], #g-frame [data-act=awards], #g-frame [data-act=day], #g-frame [data-act=panno], #g-frame [data-act=claim]').length,bad}}"""
async def s_head3(b, e):
    """UI-03, UI-04, CH-01: вторая строка шапки не меняет вид по ходу расклада; плитка серии только когда серия идёт; итоговый вид шапки в пяти окнах: «№N» или «№N · глава», счётчик, «Домой» и «Пауза», никаких ссылок над полем"""
    for w, h, n in ((360, 640, 19), (390, 844, 5), (844, 390, 20)):
        g, c = await opened(b, e, w, h, q=f'?level={n}', ls=BEST % n); seen = set()
        for _ in range(12):
            t = await g.text('#g-frame .stat'); seen.add('очк' in t); run = await g.ev('__tiles.state().run'); need((await g.ev("!!document.querySelector('#g-frame .stat .tile')")) == (run > 1), f'{w}×{h}: плитка серии при {run}')
            m = (await g.ev(STEP))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(250)
        # на телефоне слово «очков» уступает место длине серии и «+10» (ST-10); главное — вид строки не меняется по ходу расклада
        need(len(seen) == 1, f'{w}×{h} №{n}: слово «очков» то есть, то нет: {seen}'); await c.close()
    # итоговый вид: №7 главы «Первая мастерская» и №19 главы «Гжель» в пяти окнах на двух языках
    WANT = {'ru': {7: ('№7', '№7 · Первая мастерская'), 19: ('№19', '№19 · Гжель')}, 'en': {7: ('No. 7', 'No. 7 · First Workshop'), 19: ('No. 19', 'No. 19 · Gzhel')}}
    async def one(w, h, n, lang):
        g, c = await opened(b, e, w, h, q=f'?level={n}&lang={lang}', ls=BEST % n, has_touch=w < 900, is_mobile=w < 900); await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]')); await g.wait(500); r = await g.p.evaluate(HEAD); at = f'{w}×{h} №{n} {lang}'
        short, full = WANT[lang][n]; name = r['t'][0] if r['t'] else ''; need(name == short or name.startswith(short + ' · ') , f'{at}: название «{name}», а не «{short}» или «{full}»'); need(name.startswith(full) or w < 600 or h < 500, f'{at}: в широком окне название без главы: «{name}»')
        need(len(r['t']) >= 2 and any(ch.isdigit() for ch in ' '.join(r['t'][1:])), f'{at}: под названием нет счётчика: {r["t"]}'); need(not r['bad'], f'{at}: {r["bad"][:3]}'); need(r['links'] == 0, f'{at}: над полем остались ссылки узора, пути или наград')
        need(set(r['acts']) >= {'home', 'menu', 'undo', 'hint', 'shuffle'} and not set(r['acts']) & {'path', 'awards', 'settings', 'rules'}, f'{at}: кнопки рамки {r["acts"]}'); await c.close()
    for lang in ('ru', 'en'): await asyncio.gather(*[one(w, h, n, lang) for w, h in FIVE for n in (7, 19)])
async def s_win3(b, e):
    '''B-06, T-14, T-15: карточка с звёздами и строками, событие победы с полями, один шаг до следующего, перезагрузка показывает то же и ничего не добавляет'''
    g, _ = await opened(b, e, 320, 568, q='?level=7&sink=/collect', ls=BEST % 7); await whole(g); t = await g.text(); need(all(x in t for x in ('№7', 'Первая мастерская', 'Пары ', 'Без помощи', 'при норме', 'Счёт', 'при норме')), t); need(await g.ev("document.querySelectorAll('#g-card .star').length") == 3, 'нет трёх звёзд'); p = await g.ls('tiles-progress')
    w = [x for x in json.loads(await g.ls('tiles-log')) if x['e'] == 'board_win']; need(len(w) == 1 and all(k in w[0] for k in ('score', 'stars', 'sec', 'norm', 'series', 'pace', 'map', 'ch', 'form', 'n')) and w[0]['map'] == 3, 'событие победы: ' + str(w))
    await g.goto(BASE + '?sink=/collect'); await g.won(); need(await g.text() == t and await g.ls('tiles-progress') == p, 'после перезагрузки карточка другая: ' + await g.text()); await g.act('next'); await g.wait(600); s = await g.st(); need(s['lvl'] == 8 and s['card'] is None, 'до следующего больше одного нажатия')
async def s_move3(b, e):
    '''T-09: сохранение сборки 7ff95e2 на №18 с двумя печатями и пятью узорами: всё на месте, у пройденных одна звезда, старая партия доигрывается без серий'''
    old = "(()=>{const L=PURE.dealParts(18,'tall',{ver:2}),s0=PURE.startPart(L[0]),{sc,...o}=JSON.parse(JSON.stringify(PURE.packGame({mode:'main',id:'old18',deck:L[0].deck,sil:L[0].sil,lvl:18,ms:9000,...(L.length>1?{multi:{i:0,list:L,res:[]}}:{})},PURE.pair(s0,...PURE.pairs(s0)[0]))));o.rev=3;return JSON.stringify(o)})()"
    n = await b.new_page(); await n.goto(BASE); raw = await n.evaluate(old); await n.close()
    g, _ = await opened(b, e, 390, 844, ls=PANNO(5)[:-1] + ",'tiles-progress':{v:1,hard:{10:'2026-12-20',15:'2026-12-21'}},'tiles-main':" + json.dumps(raw) + "}"); s = await g.st(); need(s['lvl'] == 18 and await g.ev('PURE.moves(__tiles.state()).length') == 1, 'партия: ' + str(s)); need(len(json.loads(await g.ls('tiles-panno'))['got']) == 5, 'панно')
    p = await prog(g); need(p['v'] == 3 and p['next'] == 18 and p['hard'] == {'10': '2026-12-20', '15': '2026-12-21'} and len(p['best']) == 17 and all(q['s'] == 1 and q['p'] == 0 for q in p['best'].values()), 'прогресс: ' + str(p)[:200])
    await g.act('menu'); await g.act('awards'); await g.wait(300); t = await g.ev("document.getElementById('scr').innerText"); need('20.12.26' in t and '21.12.26' in t and '17 из 180' in t and 'Ученик' in t, 'награды: ' + t[:300]); await g.p.keyboard.press('Escape'); await g.wait(450); need(await g.scr() == 'home', 'Esc из «Наград» не вернул в мастерскую'); await g.p.keyboard.press('Escape'); await g.wait(200); need(await g.ev("document.getElementById('scr').hidden"), 'Esc не закрыл')
    await whole(g); t = await g.text(); need('в серии' not in t and 'Счёт' in t, 'серии у старой партии: ' + t); p = await prog(g); need(p['best']['18']['p'] > 0 and p['best']['18']['s'] >= 1, 'рекорд №18'); await g.act('next'); await g.wait(600); need((await g.ev('__tiles.cur().deck')).startswith('m3:'), 'после старой партии не новая карта')
OVER = '''()=>{const o=[],W=innerWidth,H=innerHeight,S=document.getElementById('scr');for(const e of document.querySelectorAll('#g-card text,#g-card .btn,#g-frame text,#g-frame .btn,#scr button,#scr small,#scr b,#scr em,#scr td')){const r=e.getBoundingClientRect();if(!r.width)continue;if(r.left<-.5||r.right>W+.5||(!e.closest('#scr')&&(r.top<-.5||r.bottom>H+.5)))o.push('за краем: '+(e.textContent||'').slice(0,30))}
 if(!S.hidden&&S.scrollWidth>S.clientWidth)o.push('экран шире окна');for(const e of S.querySelectorAll('.nd-n'))if(e.scrollWidth>e.clientWidth)o.push('обрезано: '+e.textContent);for(const e of S.querySelectorAll('button,summary'))if(e.getBoundingClientRect().height&&e.getBoundingClientRect().height<43.5)o.push('мелкая кнопка '+e.textContent);
 const t=[...document.querySelectorAll('#g-card text')].map(e=>e.getBoundingClientRect()).filter(r=>r.width);for(let i=0;i<t.length;i++)for(let j=i+1;j<t.length;j++){const a=t[i],b=t[j];if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>7)o.push('строки налезают')}
 for(const e of document.querySelectorAll('#g-card text,#g-frame text'))if(+e.getAttribute('font-size')<14)o.push('мелко: '+e.textContent);for(const e of S.querySelectorAll('*'))if(e.children.length==0&&e.textContent.trim()&&parseFloat(getComputedStyle(e).fontSize)<14)o.push('мелко: '+e.textContent.slice(0,20));return o}'''
FIT = """(main)=>{const o=[],W=innerWidth,H=innerHeight,S=document.getElementById('scr'),on=!S.hidden,box=e=>e.getBoundingClientRect();
 if(document.documentElement.scrollWidth>W||document.body.scrollWidth>W||(on&&S.scrollWidth>S.clientWidth))o.push('горизонтальная прокрутка');
 if(on){for(const e of S.querySelectorAll('button,summary,textarea')){const r=box(e);if(r.width&&(r.width<43.5||r.height<43.5))o.push('кнопка меньше 44: '+(e.textContent||e.className).trim().slice(0,24)+' '+Math.round(r.width)+'×'+Math.round(r.height))}
  for(const e of S.querySelectorAll('button,h2,h3,b,span,small,em,th,td,p'))if(e.clientWidth>3&&e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).overflowX!=='visible')o.push('обрезано: '+e.textContent.trim().slice(0,24));
  for(const e of S.querySelectorAll('button,h2,h3,p,.home-art,textarea,table')){const r=box(e);if(r.width&&(r.left<-.5||r.right>W+.5))o.push('за краем: '+(e.textContent||e.className).trim().slice(0,24))}}
 else for(const e of document.querySelectorAll(document.querySelector('#g-card .card-g')?'#g-card .btn':'#g-frame .btn')){const f=e.querySelector('.b-face,circle,rect'),r=box(f||e);if(r.width&&(r.width<43.5||r.height<43.5))o.push('кнопка меньше 44: '+(e.getAttribute('aria-label')||e.textContent).trim().slice(0,24)+' '+Math.round(r.width)+'×'+Math.round(r.height))}
 if(main){const m=document.querySelector(main);if(!m)o.push('нет главного действия '+main);else{const r=box(m);if(r.top<-.5||r.bottom>H+.5||r.left<-.5||r.right>W+.5)o.push('главное действие за краем')}}
 return o}"""
async def whole_b(g):
    # пройти расклад и остаться на карточке с мастерской
    for _ in range(4):
        await g.solve(); m = await g.ev("(()=>{const m=__tiles.cur().multi;return m?[m.i,m.list.length]:[0,1]})()")
        if m[0] == m[1] - 1: break
        await g.until(f"{PART}==={m[0] + 1}&&!document.querySelector('.pass')", what='следующее поле'); await g.wait(400)
    await g.won(b=True); need(await g.ev("!!document.querySelector('#g-card svg.ws')"), 'на карточке победы нет мастерской')
WALL = "(()=>{const l=[...document.querySelectorAll('#scr .home-art > svg')];return l.length===1&&!l[0].classList.contains('ws-sl')?+l[0].dataset.wall:-1})()"
async def s_screens(b, e):
    """T-11, UI-15, Q-27: поле, пауза, мастерская, «Уровни», «Награды», «Настройки», данные, перенос и обе карточки победы в пяти окнах на двух языках: ничего не обрезано и не налезает, нет горизонтальной прокрутки, кнопки не меньше 44, поле и полка видны целиком, главное действие на месте"""
    async def one(w, h, lang):
        bad = []
        async def look(g, k, main=None):
            r = await g.p.evaluate(OVER) + await g.p.evaluate(FIT, main); bad.extend(f'{w}×{h} {lang} {k}: {x}' for x in r[:3])
        # плотное поле №47: шапка, полка, пауза и все экраны мастерской
        g, c = await opened(b, e, w, h, q=f'?lang={lang}', ls=BEST % 47, home=True); need(await g.scr() == 'home', f'{w}×{h}: вернувшегося игрока встречает не мастерская')
        r = await g.ev("(()=>{const q=s=>document.querySelector(s).getBoundingClientRect(),a=q('.home-art'),p=q('.home-play'),S=document.getElementById('scr');return [a.top>=0&&a.left>=0&&a.right<=innerWidth+.5&&a.bottom<=innerHeight+.5,p.top>=0&&p.bottom<=innerHeight+.5,S.scrollHeight<=S.clientHeight+1,Math.round(a.width),Math.round(a.height)]})()")
        need(r[0] and r[1] and r[2] and min(r[3], r[4]) >= 150, f'{w}×{h} {lang}: мастерская не помещается целиком (сцена, «Играть», без прокрутки, размер сцены): {r}')
        await look(g, 'мастерская', '#scr .home-play')
        for wl in (1, 0, 2, 0):
            await g.tap('wall', v=wl); await g.until(WALL + f'==={wl}', what=f'стена {wl}'); r = await g.ev(HOTS); need(not r['hit'] and not r['out'] and not r['small'], f'{w}×{h} {lang}, стена {wl}: пересечения {r["hit"]}, за сценой {r["out"]}, мельче 44 {r["small"]}')
            if wl: await look(g, f'стена {wl}', '#scr .home-play')
        for k in ('path', 'awards', 'settings'):
            await g.tap(k); await g.wait(420); need(await g.scr() == k, f'{w}×{h}: не открылся экран {k}')
            if k == 'awards': await g.ev("document.querySelector('#scr details').open=true;0")
            await look(g, k, '#scr .scr-b')
            if k == 'settings':
                for d in ('data', 'move', 'name', 'table'): await g.tap(d); await g.wait(420); need(await g.scr() == d, f'{w}×{h}: не открылся экран {d}'); await look(g, d, '#scr .scr-b'); await g.p.keyboard.press('Escape'); await g.wait(420)
            await g.p.keyboard.press('Escape'); await g.wait(420); need(await g.scr() == 'home', f'{w}×{h}: {k} не вернул в мастерскую')
        await g.tap('play'); await g.wait(300); need(await g.scr() is None, 'мастерская не закрылась'); await look(g, 'поле №47')
        f = await g.ev("(()=>{const o=[];for(const e of document.querySelectorAll('.tile .t-face,.tile rect.t-side,#g-frame rect.slot,#g-frame .btn')){const r=e.getBoundingClientRect();if(r.left<-.5||r.top<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5)o.push(e.getAttribute('class'))}return o})()"); need(not f, f'{w}×{h} {lang}: поле или полка за краем: {f[:3]}')
        await g.act('menu'); await g.wait(400); await look(g, 'пауза', '#g-card [data-act="close"]'); await c.close()
        # финал главы №10: карточка с мастерской и анонсом, затем сводка
        g, c = await opened(b, e, w, h, q=f'?level=10&lang={lang}', ls=BEST % 10); await whole_b(g); await g.wait(1300); await look(g, 'победа №10', '#g-card [data-act="next"]')
        await g.click('#g-card [data-act="details"]'); await g.wait(300); await look(g, 'сводка №10', '#g-card [data-act="next"]'); await c.close()
        # №5: выбор занавесок на карточке
        g, c = await opened(b, e, w, h, q=f'?level=5&lang={lang}', ls=BEST % 5); await whole_b(g); await g.wait(1300); need(await g.ev("document.querySelectorAll('#g-card [data-act^=curt]').length") == 2, f'{w}×{h} {lang}: на карточке №5 нет двух занавесок'); await look(g, 'победа №5', '#g-card [data-act="next"]'); await c.close()
        # заказ дня: карточка до старта, поле, карточка со вчерашним заказом, подтверждение замены, победа с третьим участком и примеркой, «Награды» с заказами и «Первым панно»
        g, c = await opened(b, e, w, h, q=f'?level=6&lang={lang}', ls=(BEST % 6)[:-5] + "," + ORDS(2) + "," + PANNO(3)[1:-1] + "}})()"); await order_card(g); await g.wait(500); await look(g, 'заказ до старта', '#g-card [data-act="orderGo"]')
        await g.act('orderGo'); await g.until("__tiles.mode()==='day'", what='партия заказа'); await g.wait(700); await look(g, 'поле заказа')
        f = await g.ev("(()=>{const o=[];for(const e of document.querySelectorAll('.tile .t-face,.tile rect.t-side,#g-frame rect.slot,#g-frame .btn')){const r=e.getBoundingClientRect();if(r.left<-.5||r.top<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5)o.push(e.getAttribute('class'))}return o})()"); need(not f, f'{w}×{h} {lang}: поле заказа или полка за краем: {f[:3]}')
        m = (await g.ev(STEP))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(500); await g.act('exit'); await g.wait(700); await g.ev("window.name=String(864e5)"); await g.reload()
        await order_card(g); await g.wait(500); need(await g.ev("document.querySelectorAll('#g-card [data-act]').length") >= 4, f'{w}×{h} {lang}: на карточке со вчерашним заказом меньше четырёх действий'); await look(g, 'заказ со вчерашним', '#g-card [data-act="orderGo"]')
        await g.act('orderNew'); await g.until("__tiles.card()==='orderSwap'", what='подтверждение замены'); await g.wait(400); await look(g, 'замена заказа', '#g-card [data-act="orderSwapDo"]')
        await g.act('orderGo'); await g.until("__tiles.mode()==='day'&&!__tiles.card()", what='вчерашний заказ'); await g.wait(500); await order_win(g); await g.wait(1300)
        need(await g.ev("document.querySelectorAll('#g-card [data-act^=orn]').length") == 2, f'{w}×{h} {lang}: на победе с третьим участком нет двух примерок'); await look(g, 'победа заказа', '#g-card [data-act="exit"]')
        await g.click('#g-card .b-home, #g-card [data-act="home"]'); await g.until("__tiles.scr()==='home'", what='мастерская'); await look(g, 'мастерская с рамой', '#scr .home-play'); await g.tap('awards'); await g.wait(420)
        need(await g.ev("!!document.getElementById('sec-orders')&&!!document.getElementById('sec-panno')"), f'{w}×{h} {lang}: в «Наградах» нет заказов или «Первого панно»'); await look(g, 'награды с заказами', '#scr .scr-b'); await c.close()
        # перенос: разобранная строка со сводкой и отмеченной кнопкой выбора партии, затем подтверждение
        g, c = await opened(b, e, w, h, q=f'?level=12&lang={lang}', ls=BEST % 12); m = (await g.ev(STEP))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(1300)
        await g.act('settings'); await g.wait(420); await g.tap('move'); await g.wait(420); await g.ev(f"document.getElementById('mv-in').value={json.dumps(line)};0"); await g.tap('check'); await g.wait(300)
        r = await g.ev("['mine','theirs'].map(k=>(document.querySelector('#scr [data-scr='+k+']')||{getAttribute:()=>null}).getAttribute('aria-pressed'))"); need(r == ['false', 'true'], f'{w}×{h} {lang}: выбор партии не отмечен (по умолчанию та, что дальше): {r}')
        need(await g.ev("document.querySelectorAll('#scr .mv-t td').length") == 3, f'{w}×{h} {lang}: в сводке переноса не три строки'); await look(g, 'разбор переноса', '#scr [data-scr="apply"]')
        await g.tap('mine'); await g.wait(300); r = await g.ev("['mine','theirs'].map(k=>document.querySelector('#scr [data-scr='+k+']').getAttribute('aria-pressed'))"); need(r == ['true', 'false'], f'{w}×{h} {lang}: нажатый выбор не отмечен: {r}')
        await g.tap('apply'); await g.wait(1200); need(await g.scr() == 'move' and len((await g.ev("(document.querySelector('#scr .mv-msg')||{}).textContent||''")).strip()) > 8, f'{w}×{h} {lang}: после переноса нет подтверждения'); await look(g, 'после переноса', '#scr .scr-b'); await c.close()
        return bad
    # строка переноса с начатой партией №18 — одна на все окна
    g, c = await opened(b, e, 390, 844, q='?level=18', ls=BEST % 18); m = (await g.ev(STEP))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(1300)
    await g.act('settings'); await g.wait(420); await g.tap('move'); await g.wait(420); line = await g.ev("document.getElementById('mv-out').value"); await c.close()
    bad = []
    for l in ('ru', 'en'): bad += sum(await asyncio.gather(*[one(w, h, l) for w, h in FIVE]), [])
    need(not bad, '; '.join(bad[:8]))
async def s_path(b, e):
    """D-04: пять следующих видны и не нажимаются, двойное нажатие на «Домой» ничего не запускает, время под экраном стоит, новое в «Наградах» отмечено точкой"""
    g, _ = await opened(b, e, 844, 390, q='?level=24', ls=(BEST % 24).replace('fresh:0', 'fresh:1').replace('first:1,', 'first:1,orderSeen:new Date().toJSON().slice(0,10),', 1)); dots = "document.querySelectorAll('#g-frame circle.bdg').length"; d0 = await g.ev(dots); need(d0 > 0, 'нет точки'); q = await g.ev(f"({PT})('#g-frame [data-act=\"home\"]')"); await g.p.mouse.dblclick(*q); await g.wait(500); s = await g.st(); need(s['mode'] == 'main' and s['lvl'] == 24 and await g.scr() == 'home', 'двойное нажатие на «Домой» ушло дальше мастерской: ' + str(s))
    await g.tap('path'); await g.wait(450)
    need(await g.ev("[document.querySelectorAll('#scr .done').length,document.querySelectorAll('#scr .next').length,document.querySelectorAll('#scr .now').length]") == [23, 5, 1], 'узлы'); ms = await g.ev('__tiles.cur().ms||0'); await g.ev("window.name='20000';0"); await g.p.click('#scr .now'); await g.wait(200); need(await g.scr() is None, '«Сейчас» не вернуло в расклад'); await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]')); await g.wait(100); need(await g.ev('__tiles.cur().ms') - ms < 9000, 'время под экраном шло')
    await g.act('awards'); await g.wait(300); await g.p.keyboard.press('Escape'); await g.wait(450); await g.p.keyboard.press('Escape'); await g.wait(200); need((await prog(g))['fresh'] == 0 and await g.ev(dots) == d0 - 1, 'точка осталась')
# ---------- ТЗ 3.2, этап 1 ----------
FIVE = ((320, 568), (360, 640), (412, 915), (844, 390), (1280, 800))
async def logs(g): await g.wait(1700); return json.loads(await g.ls('tiles-log') or '[]')
CAPS = '''()=>{const q=s=>[...document.querySelectorAll(s)],box=e=>e.getBoundingClientRect(),hit=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5;
 const l=q('#g-frame .cap-l')[0],m=q('#g-frame .cap-m')[0],bad=[];
 for(const t of [l,m].filter(Boolean)){const r=box(t);if(r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight)bad.push('за краем');if(+t.getAttribute('font-size')<14)bad.push('мелко');
  for(const o of q('#g-frame rect.slot,#g-frame .btn .b-face,.tile'))if(hit(r,box(o)))bad.push('подпись на '+(o.getAttribute('class')||o.tagName))}
 if(l&&m&&hit(box(l),box(m)))bad.push('подписи налезают');
 return {l:l?l.textContent:null,m:m?m.textContent.replace(/\\u00a0/g,' '):null,more:q('#g-frame [data-act="more"]').length,chip:(q('#g-frame .btn[data-act="more"] text')[0]||{}).textContent||null,bad,tools:__tiles.view().tools.h,frame:__tiles.view().frame,labels:__tiles.view().labels}}'''
async def s_cap(b, e):
    """Q-01, RK-01, UI-11: над полкой написано, сколько в ней мест, в пяти окнах на двух языках: №29 — два и «+ Место», №30 — два без расширения, №50 — одно; после открытия — три"""
    T = {'ru': ('Полка · 2 места', '+ Место', 'Место', 'Полка · 1 место', 'Полка · 3 места'), 'en': ('Shelf · 2 slots', '+ Slot', 'Slot', 'Shelf · 1 slot', 'Shelf · 3 slots')}
    async def one(w, h, lang):
        two, plus, short, single, three = T[lang]; at = f'{w}×{h} {lang}'
        g, c = await opened(b, e, w, h, q=f'?level=29&lang={lang}', ls=BEST % 29, has_touch=w < 900, is_mobile=w < 900); r = await g.ev(CAPS)
        need(r['l'] == two and not r['bad'], f'{at} №29: {r}'); need(r['m'] == plus or r['chip'] == short, f'{at} №29: нет «+ Место»: {r}'); need(r['more'] >= 1, f'{at} №29: место нельзя открыть')
        if (w, h) == (360, 640): need(r['frame'] == 'portrait' and r['tools'] == 132, f'{at}: низ рамки {r["tools"]}')
        if (w, h) == (844, 390): need(r['frame'] == 'wide', f'{at}: рамка {r["frame"]}')
        await g.act('more'); await g.wait(500); r = await g.ev(CAPS); need((await g.st())['cap'] == 3 and r['l'] == three and r['m'] is None and r['more'] == 0 and not r['bad'], f'{at} №29 после открытия: {r}')
        await g.p.goto(BASE + f'?level=30&lang={lang}'); await g.wait(500); r = await g.ev(CAPS); need(r['l'] == two and r['m'] is None and r['more'] == 0 and not r['bad'] and (await g.st())['cap'] == 2, f'{at} №30: {r}')
        await g.p.goto(BASE + f'?level=50&lang={lang}'); await g.wait(500); r = await g.ev(CAPS); need(r['l'] == single and r['m'] is None and r['more'] == 0 and not r['bad'] and (await g.st())['cap'] == 1, f'{at} №50: {r}')
        need(not await g.p.evaluate(OVER), f'{at} №50: ' + str(await g.p.evaluate(OVER))); await c.close()
    await asyncio.gather(*[one(w, h, l) for w, h in FIVE for l in ('ru', 'en')])
STUCK = "(want=>{for(let seed=1;seed<60;seed++){const r=PURE.rng(seed);let s=__tiles.state();const out=[];for(let k=0;k<400&&!PURE.cleared(s);k++){if(PURE.stuck(s)){if(s.shelf.length===s.cap&&s.cap===2&&PURE.slotSaves(s,3,20000)===want)return out;break}const ps=PURE.pairs(s),os=s.shelf.length<s.cap?s.tiles.map((t,i)=>i).filter(i=>PURE.open(s,i)&&!s.shelf.includes(i)):[];if(!ps.length&&!os.length)break;if(os.length&&(r()<.45||!ps.length)){const a=os[Math.floor(r()*os.length)];out.push({t:'shelf',a});s=PURE.shelve(s,a)}else{const [a,b]=ps[Math.floor(r()*ps.length)];out.push({t:'pair',a,b});s=PURE.pair(s,a,b)}}}return null})"
async def s_stuck3(b, e):
    """RK-01: в карточке «Ходов нет» «Ещё место» есть, только когда решатель подтвердил разборку с третьим местом; иначе — отмена, перемешивание и «Начать заново»; ничего не тратится само"""
    seen = set()
    for n in (3, 8, 14, 6):
        for want in ('true', 'false'):
            if want in seen: continue
            g, c = await opened(b, e, ls=BEST % n, q=f'?level={n}'); mv = await g.ev(STUCK + f'({want})')
            if mv:
                need(await g.ev('__tiles.play(' + json.dumps(mv) + ')'), 'запись не сыграна'); await g.until("__tiles.card()==='stuck'", 4000, 'ходов нет'); await g.wait(400)
                acts = await g.ev("[...document.querySelectorAll('#g-card .btn')].map(b=>b.dataset.act)"); s = await g.st(); need(s['cap'] == 2 and await g.ev('__tiles.state().shuffles') == 0, 'что-то потрачено само: ' + str(s))
                need(acts == (['undo', 'moreDo', 'shuffleDo'] if want == 'true' else ['undo', 'shuffleDo', 'restart']), f'№{n}, место спасает: {want}, кнопки {acts}'); seen.add(want)
                ev = [x for x in await logs(g) if x['e'] == 'dead_end']; need(len(ev) == 1 and ev[0]['why'] == 'stuck' and ev[0]['exit'] is True and ev[0]['slot'] is (want == 'true'), 'dead_end: ' + str(ev))
            await c.close()
    need(seen == {'true', 'false'}, 'не нашли оба случая: ' + str(seen))
    # №30: полка в два места без расширения — места в карточке нет никогда
    g, c = await opened(b, e, ls=BEST % 30, q='?level=30'); mv = await g.ev(STUCK.replace('s.cap===2&&PURE.slotSaves(s,3,20000)===want', 'true') + '(0)'); need(mv, 'нет остановки на №30'); await g.ev('__tiles.play(' + json.dumps(mv) + ')'); await g.until("__tiles.card()==='stuck'", 4000, 'ходов нет на №30')
    need('moreDo' not in await g.ev("[...document.querySelectorAll('#g-card .btn')].map(b=>b.dataset.act)"), 'место на №30')
async def s_mix(b, e):
    """RK-13: перемешивание оставляет снятые пары и полку, новое поле разбирается с этой полкой; при сбое поле, полка и счёт прежние, расход не записан"""
    snap = "JSON.stringify([__tiles.state().tiles.map(t=>t.face),__tiles.state().gone,__tiles.state().shelf,__tiles.state().shuffles,__tiles.state().cap])"
    for n, cap in ((7, 2), (50, 1)):
        g, c = await opened(b, e, ls=BEST % n, q=f'?level={n}')
        for m in (await g.ev(STEP))[:3]: await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a']))
        a = await g.ev("__tiles.state().tiles.findIndex((t,i)=>PURE.open(__tiles.state(),i)&&!__tiles.state().shelf.includes(i)&&__tiles.state().shelf.length<__tiles.state().cap)")
        if a >= 0: await g.shelf(a)
        s0 = json.loads(await g.ev(snap)); await g.ev("window.__re=PURE.reshuffle;PURE.reshuffle=()=>null;0"); await g.act('shuffle'); await g.wait(600)
        need(json.loads(await g.ev(snap)) == s0, f'№{n}: сбой изменил партию'); t = await g.text('#g-tip'); need('не получилось' in t, f'№{n}: о сбое не сказано: {t}')
        ev = await logs(g); need(not [x for x in ev if x['e'] == 'help_used' and x['kind'] == 'shuffle'] and [x for x in ev if x['e'] == 'shuffle_failed'], f'№{n}: сбой записан расходом')
        await g.ev("PURE.reshuffle=()=>{throw new Error('сбой')};0"); await g.act('shuffle'); await g.wait(400); need(json.loads(await g.ev(snap)) == s0, f'№{n}: ошибка раздачи изменила партию')
        await g.ev("PURE.reshuffle=window.__re;0"); await g.act('shuffle'); await g.wait(900); s1 = json.loads(await g.ev(snap))
        need(s1[3] == s0[3] + 1 and s1[1] == s0[1] and s1[2] == s0[2] and s1[4] == cap and sorted(s1[0]) == sorted(s0[0]), f'№{n}: после перемешивания {s1[1:]} было {s0[1:]}')
        need(all(s1[0][i] == s0[0][i] for i in range(len(s0[1])) if s0[1][i] and i not in s0[2]), f'№{n}: снятые пары изменились'); need(await g.ev("PURE.solve(__tiles.state(),40000).status") == 'solved', f'№{n}: поле не разбирается с полкой в {cap}')
        ev = await logs(g); h = [x for x in ev if x['e'] == 'help_used' and x['kind'] == 'shuffle']; need(len(h) == 1 and h[0]['remaining'] is None and h[0]['steps_rewound'] == 0, f'№{n}: help_used {h}')
        await g.solve(); await g.until("__tiles.card()==='done'||__tiles.cur().multi", what='разбор после перемешивания'); await c.close()
async def s_old32(b, e):
    """MP-07, Q-12: партии сборки cf0fbe8 (основная, повтор и трудная) открываются на том же ходу, по своей карте и правилам, после хода и перезагрузки продолжаются и доигрываются"""
    fix = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tests', 'fixtures', 'saves-cf0fbe8.json'), encoding='utf-8'))
    key = "JSON.stringify((s=>({gone:s.gone.map(v=>+v),shelf:s.shelf,faces:s.tiles.map(t=>t.face),cap:s.cap,ser:s.ser,form:s.form}))(__tiles.state()))"
    for name, slot in (('main', 'tiles-main'), ('again', 'tiles-again'), ('hard', 'tiles-main')):
        rec = fix[name]['rec']; want = fix[name]['key']; n = rec['lvl']
        ls = (BEST % (n + (1 if name == 'again' else 0)))[:-5] + ",'" + slot + "':" + json.dumps(json.dumps(rec)) + (",'tiles-mode':'again'" if name == 'again' else '') + "}})()"
        g, c = await opened(b, e, 390, 844, ls=ls); k = json.loads(await g.ev(key)); cur = json.loads(await g.ev('JSON.stringify(__tiles.cur())'))
        need(all(k[f] == want[f] for f in k), f'{name}: положение другое: {k}'); need(cur['deck'] == rec['deck'] and cur['rv'] == 3 and cur['mode'] == rec['mode'] and cur['id'] == rec['id'] and cur.get('h') == 1 and cur.get('u') == 2, f'{name}: партия {cur}')
        ev = await logs(g); need([x['e'] for x in ev].count('board_resume') == 1 and 'board_start' not in [x['e'] for x in ev], f'{name}: продолжение записано началом: ' + str([x['e'] for x in ev]))
        r = next(x for x in ev if x['e'] == 'board_resume'); need(r['rules_version'] == 3 and r['map'] == 3 and r['deck'] == rec['deck'], f'{name}: версии в событии: {r}')
        m = (await g.ev(STEP))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(300); k1 = await g.ev(key); await g.reload(); need(await g.ev(key) == k1 and await g.ev('__tiles.cur().deck') == rec['deck'], f'{name}: после хода и перезагрузки положение другое')
        saved = json.loads(await g.ls(slot)); need(saved['rv'] == 3 and saved['faces'] == rec['faces'] and saved['deck'] == rec['deck'], f'{name}: запись после хода: rv {saved.get("rv")}')
        await whole(g); w = [x for x in await logs(g) if x['e'] == 'board_win']; need(len(w) == 1 and w[0]['rules_version'] == 3 and w[0]['deck'].startswith('m3:'), f'{name}: победа {w}'); await c.close()
RET3 = "(()=>{for(let seed=1;seed<80;seed++){const r=PURE.rng(seed);let s=__tiles.state(),dead=-1;const out=[];for(let k=0;k<60&&!PURE.cleared(s);k++){if(dead>=0&&out.length===dead+3)return out;const ps=PURE.pairs(s),os=s.shelf.length<s.cap?s.tiles.map((t,i)=>i).filter(i=>PURE.open(s,i)&&!s.shelf.includes(i)):[];if(!ps.length&&!os.length)break;if(os.length&&(r()<.5||!ps.length)){const a=os[Math.floor(r()*os.length)];out.push({t:'shelf',a});s=PURE.shelve(s,a)}else{const [a,b]=ps[Math.floor(r()*ps.length)];out.push({t:'pair',a,b});s=PURE.pair(s,a,b)}if(dead<0){const v=PURE.solve(s,20000).status;if(v==='dead')dead=out.length-1;else if(v!=='solved')break}}}return null})()"
BADKEY = "name|card|token|payment|account"
async def s_events(b, e):
    """AN-02, AN-03, §9.1: общие поля во всех событиях, одно нажатие — одно tile_tap, помощь пишется help_used, начало расклада одно, продолжение не добавляет попытку, победа несёт итог"""
    g, c = await opened(b, e, 390, 844, q='?level=6&log', ls=BEST % 6); s0 = "__tiles.state()"
    shut = await g.ev(f"{s0}.tiles.findIndex((t,i)=>!PURE.open({s0},i))"); free = await g.ev(f"{s0}.tiles.findIndex((t,i)=>PURE.open({s0},i))")
    await g.tile(shut); await g.wait(200); await g.tile(free); await g.wait(150); await g.tile(free); await g.wait(150)
    ev = await logs(g); k = [x['e'] for x in ev]; need(k.count('tile_tap') == 3 and k.count('blocked_tap') == 1 and [x['ok'] for x in ev if x['e'] == 'tile_tap'] == [False, True, True], 'нажатия: ' + str(k))
    need(k.count('board_start') == 1 and k.count('first_open') == 1 and k.count('session_start') == 1, 'начало: ' + str(k)); st = next(x for x in ev if x['e'] == 'board_start')
    for x in ev:
        need(all(f in x for f in ('e', 'id', 'u', 'd', 't', 'v', 'g', 'mode', 'n', 'form', 'run', 'map', 'deck', 'experiment_id', 'variant', 'rules_version', 'source', 'platform')), 'нет общих полей: ' + str(sorted(x)))
        need(x['platform'] == 'web' and x['source'] == 'test' and x['experiment_id'] is None and x['variant'] is None and isinstance(x['t'], int) and len(x['d']) == 10, 'общие поля: ' + str(x))
        need(not [f for f in x if any(w in f.lower() for w in BADKEY.split('|'))] and len(x['id']) <= 64 and len(x['u']) <= 64, 'запретное поле: ' + str(sorted(x)))
    fo = next(x for x in ev if x['e'] == 'first_open'); need(fo['mode'] is None and fo['n'] is None and fo['run'] is None and fo['deck'] is None and fo['rules_version'] is None and 'tz' in fo, 'вне партии игровые поля не пустые: ' + str(fo))
    need(st['rules_version'] == 4 and st['n'] == 6 and st['mode'] == 'main' and st['tries'] == 1, 'начало расклада: ' + str(st))
    # подсказка по кнопке, ход, отмена, перезагрузка
    await g.act('hint'); await g.wait(300); m = (await g.ev(STEP))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(300); await g.act('undo'); await g.wait(500); await g.reload(); await g.wait(300)
    ev = await logs(g); k = [x['e'] for x in ev]; h = [(x['kind'], x['remaining'], x['steps_rewound']) for x in ev if x['e'] == 'help_used']
    need(h == [('hint', None, 0), ('undo', None, 1)] and not {'hint_used', 'undo', 'dead_back', 'shuffle', 'dead_shown'} & set(k), 'помощь: ' + str(h) + str(k))
    need(k.count('board_start') == 1 and k.count('board_resume') == 1 and next(x for x in ev if x['e'] == 'board_resume')['tries'] == 1, 'продолжение: ' + str(k))
    await whole(g); ev = await logs(g); w = [x for x in ev if x['e'] == 'board_win']; need(len(w) == 1, 'побед ' + str(len(w))); w = w[0]
    need(w['attempt'] == 1 and w['no_returns'] is False and w['returns'] == 1 and w['steps_rewound'] == 1 and w['help_mode'] == 'free' and w['stars'] in (1, 2, 3) and w['max_series'] >= 1 and w['ms'] > 0 and w['rules_version'] == 4 and w['deck'] and w['form'], 'итог победы: ' + str(w))
    await c.close()
    # возврат из тупика на три шага: один расход, три отмотанных хода; «Начать заново» — новая попытка
    for n in (6, 7, 8, 9):
        g, c = await opened(b, e, 390, 844, q=f'?level={n}', ls=BEST % n); mv = await g.ev(RET3)
        if mv and await g.ev('__tiles.play(' + json.dumps(mv) + ')') and await g.ev("__tiles.card()==='dead'&&PURE.retreat(__tiles.state())") == 3: break
        await c.close(); mv = None
    need(mv, 'не нашли тупик с возвратом на три шага'); k0 = await g.ev('PURE.moves(__tiles.state()).length'); await g.act('back'); await g.wait(600)
    need(await g.ev('PURE.moves(__tiles.state()).length') == k0 - 3 and await g.ev('[__tiles.cur().u,__tiles.cur().r]') == [3, 1], 'возврат: ' + str(await g.ev('[__tiles.cur().u,__tiles.cur().r]')))
    ev = await logs(g); h = [(x['kind'], x['steps_rewound']) for x in ev if x['e'] == 'help_used']; d = [x for x in ev if x['e'] == 'dead_end']; need(h == [('return', 3)] and len(d) == 1 and d[0]['why'] == 'dead' and d[0]['back'] == 3 and d[0]['exit'] is True, f'возврат в журнале: {h} {d}')
    await whole(g); w = next(x for x in await logs(g) if x['e'] == 'board_win'); need(w['returns'] == 1 and w['steps_rewound'] == 3 and w['no_returns'] is False and w['attempt'] == 1, 'итог после возврата: ' + str(w)); await g.act('repeat'); await g.wait(700)
    await g.act('menu'); await g.act('restart'); await g.wait(600)
    if await g.ev('__tiles.card()'): await g.act('restart'); await g.wait(600)
    await whole(g); w = [x for x in await logs(g) if x['e'] == 'board_win' and x['mode'] == 'again']; need(w and w[-1]['attempt'] == 2 and w[-1]['no_returns'] is True and w[-1]['returns'] == 0, 'вторая попытка: ' + str(w[-1:]))
async def s_exp(b, e):
    """AN-02: хранилище экспериментов запоминает пояс, дату и источник первого визита и не меняется при перезапуске; вариант из адреса — только для проверки; старый профиль помечен"""
    c = await b.new_context(viewport={'width': 390, 'height': 844}, timezone_id='Asia/Vladivostok'); g, _ = await opened(b, e, q='?level=1&utm_source=Telegram', ctx=c); x = json.loads(await g.ls('tiles-experiments'))
    need(x['tz'] == 600 and x['src'] == 'telegram' and x['test'] == 1 and x['old'] == 0 and x['a'] == {} and len(x['d0']) == 10, 'первая запись: ' + str(x)); d = await g.ev("new Date(Date.now()+600*6e4).toISOString().slice(0,10)"); ev = await logs(g)
    need(all(q['d'] == d and q['source'] == 'test' for q in ev) and next(q for q in ev if q['e'] == 'first_open')['tz'] == 600, 'дата события не по поясу первого визита: ' + str([(q['e'], q['d']) for q in ev][:3]))
    await g.p.goto(BASE + '?utm_source=other&flags=ws:a'); await g.wait(400); need(json.loads(await g.ls('tiles-experiments')) == x, 'запись изменилась при перезапуске'); await c.close()
    # другой пояс устройства при следующем запуске: дата события считается по поясу первого визита
    c = await b.new_context(viewport={'width': 390, 'height': 844}, timezone_id='America/Los_Angeles'); g, _ = await opened(b, e, q='?level=1', ctx=c, ls="{'tiles-experiments':" + json.dumps(json.dumps(x)) + ",'tiles-uid':'p0123456789abcdef'}")
    ev = await logs(g); d = await g.ev("new Date(Date.now()+600*6e4).toISOString().slice(0,10)"); need(ev and all(q['d'] == d for q in ev) and json.loads(await g.ls('tiles-experiments'))['tz'] == 600, 'пояс первого визита потерян'); await c.close()
    # профиль, который был до этой записи: в сравнение групп не идёт
    g, c = await opened(b, e, q='?level=1', ls="{'tiles-uid':'p0123456789abcdef'}"); x = json.loads(await g.ls('tiles-experiments')); need(x['old'] == 1 and x['d0'] is None, 'старый профиль: ' + str(x))
    ev = await logs(g); need('first_open' not in [q['e'] for q in ev] and next(q for q in ev if q['e'] == 'session_start').get('old') == 1, 'старый профиль в событиях')
async def s_nextday(b, e):
    """Q-28: вкладка, открытая на другой день без хода, хода не добавляет: в событиях этого дня нет ни снятой пары, ни плитки на полке, ни нажатия"""
    g, c = await opened(b, e, q='?level=6', ls=BEST % 6); m = (await g.ev(STEP))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); d0 = (await logs(g))[-1]['d']
    await g.ev("window.name=String(864e5+36e5);0"); await g.reload(); await g.wait(400); await g.act('menu'); await g.wait(300); await g.act('close'); ev = [x for x in await logs(g) if x['d'] != d0]
    need(ev and {x['e'] for x in ev} <= {'session_start', 'board_resume', 'nav'}, 'открытие на другой день: ' + str([x['e'] for x in ev])); need(not [x for x in ev if x['e'] in ('pair_removed', 'tile_shelved', 'tile_tap', 'board_start')], 'открытие выглядит ходом')
    m = (await g.ev(STEP))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); ev = [x for x in await logs(g) if x['d'] != d0]; need([x for x in ev if x['e'] in ('pair_removed', 'tile_shelved')], 'ход на другой день не записан')
async def s_queue(b, e):
    """Q-16, Q-29, SV-02, SV-05: потерянный ответ не теряет и не двоит события; 429 откладывает повтор и хранит очередь, срок переживает перезагрузку; негодное событие не запирает очередь"""
    box = "JSON.parse(localStorage.getItem('tiles-outbox')||'[]')"
    async def ctx(mode):
        c = await b.new_context(viewport={'width': 375, 'height': 812}); S = {'mode': mode, 'got': [], 'calls': 0, 'bad': None, 'sizes': []}
        async def on(route):
            S['calls'] += 1; ev = json.loads(route.request.post_data)['events']; S['sizes'].append((len(ev), len(route.request.post_data.encode())))
            if S['mode'] == 'lost': S['got'] += ev; return await route.abort()                      # сервер записал, ответ не дошёл
            if S['mode'] == '429': return await route.fulfill(status=429, headers={'Retry-After': '40'}, body='{}')
            if S['mode'] == '503': return await route.fulfill(status=503, body='{}')
            if S['bad'] and any(x['id'] == S['bad'] for x in ev): return await route.fulfill(status=400, body='{}')
            S['got'] += ev; await route.fulfill(status=200, body='{"ok":true}')
        await c.route(lambda u: u.split('?')[0].endswith('/q16'), on); return c, S
    # Q-16: ответ потерян
    c, S = await ctx('lost'); g, _ = await opened(b, e, q='?level=1&sink=/q16', ctx=c); await g.solve(); await g.won(); await poll(lambda: S['calls'] >= 1, 8000); await g.wait(600); q = await g.ev(box); n1 = S['calls']
    need(n1 >= 1 and len(q) > 5 and {x['id'] for x in q} >= {x['id'] for x in S['got']}, f'после потерянного ответа: запросов {n1}, в очереди {len(q)}'); await g.wait(3000); need(S['calls'] == n1, 'повтор без паузы')
    S['mode'] = 'ok'; await g.goto(BASE + '?sink=/q16'); await g.until(box + '.length===0', 45000, 'очередь ушла после повтора'); ids = [x['id'] for x in S['got']]
    need({x['id'] for x in q} <= set(ids), 'события потеряны'); uniq = {x['id']: json.dumps(x, sort_keys=True) for x in S['got']}; need(all(json.dumps(x, sort_keys=True) == uniq[x['id']] for x in S['got']) and len(ids) > len(uniq), 'повтор отличается от первой отправки или его не было')
    need(all(n <= 100 and size <= 50000 for n, size in S['sizes']), 'пакет больше предела: ' + str(S['sizes']))
    # Q-29: 429 с Retry-After
    S['mode'] = '429'; S['got'] = []; await g.act('next'); await g.wait(600); m = (await g.ev(STEP))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(1700); n0 = S['calls']
    await g.ev("document.dispatchEvent(new Event('visibilitychange'))"); await g.wait(500); q = await g.ev(box); need(S['calls'] == n0 + 1 and len(q) >= 2, f'429: запросов {S["calls"] - n0}, очередь {len(q)}')
    for _ in range(3): await g.ev("document.dispatchEvent(new Event('visibilitychange'))"); await g.wait(200)
    await g.p.goto(BASE + '?sink=/q16'); await g.wait(1500); need(S['calls'] == n0 + 1 and len(await g.ev(box)) >= len(q), '429 не отложил повтор: запросов ' + str(S['calls'] - n0))
    S['mode'] = 'ok'; await g.ev("window.name='41000';0"); await g.ev("document.dispatchEvent(new Event('visibilitychange'))"); await g.until(box + '.length===0', 45000, 'очередь ушла после срока'); need({x['id'] for x in q} <= {x['id'] for x in S['got']}, '429: события потеряны'); await c.close()
    # 503 без срока: очередь цела; негодное событие (400 на весь пакет) выбрасывается одно, остальные доходят
    c, S = await ctx('503'); g, _ = await opened(b, e, q='?level=1&sink=/q16', ctx=c); await g.solve(); await g.won(); await g.wait(600); q = await g.ev(box); need(len(q) > 8 and not S['got'], '503: очередь ' + str(len(q)))
    S['mode'] = 'ok'; S['bad'] = q[4]['id']; await g.p.goto(BASE + '?sink=/q16'); await g.until(box + '.length===0', 60000, 'очередь с негодным событием разобрана')
    need({x['id'] for x in q} - {x['id'] for x in S['got']} == {S['bad']} and await g.ls('tiles-out-bad') == '1', 'негодное событие: не дошли ' + str(len({x['id'] for x in q} - {x['id'] for x in S['got']})))
async def s_data(b, e):
    """SV-07: «Что хранит игра» в настройках в пяти окнах на двух языках: состав, цель, срок 90 дней, случайный номер; текст листается, выход на месте; без адреса сказано, что ничего не уходит"""
    async def one(w, h, lang, sink):
        g, c = await opened(b, e, w, h, q=f'?level=5&lang={lang}' + ('&sink=/collect' if sink else ''), ls=BEST % 5); at = f'{w}×{h} {lang}'; await g.act('settings'); await g.wait(400); bad = await g.p.evaluate(OVER); need(not bad, f'{at} настройки: {bad[:3]}')
        await g.act('data'); await g.wait(300); t = await g.ev("document.getElementById('scr').innerText"); bad = await g.p.evaluate(OVER); need(not bad, f'{at} экран: {bad[:3]}')
        need('90' in t and await g.ls('tiles-uid') in t and ('2000' in t), f'{at}: нет срока или номера'); need((('ничего не отправляет' if lang == 'ru' else 'sends nothing') in t) != sink, f'{at}: текст не о том, что делает игра (адрес {"есть" if sink else "пуст"})')
        fit = await g.ev("(()=>{const s=document.getElementById('scr'),b=s.querySelector('.scr-b').getBoundingClientRect();return [s.scrollHeight>=s.clientHeight,b.top>=0&&b.bottom<=innerHeight&&b.width>=44&&b.height>=44,s.scrollWidth<=s.clientWidth]})()"); need(all(fit), f'{at}: прокрутка и выход {fit}')
        await g.wait(400); await g.ev("document.getElementById('scr').scrollTop=1e5;0"); await g.p.click('#scr .wide-b'); await g.wait(600); need(await g.scr() == 'settings', f'{at}: из данных не вернулись в настройки'); await g.p.keyboard.press('Escape'); await g.wait(400)
        # настройки открыты из паузы: «Назад» возвращает в паузу, а не на поле (UI-17)
        need(await g.scr() is None and (await g.st())['card'] == 'menu', f'{at}: из настроек не вернулись в паузу'); await g.p.keyboard.press('Escape'); await g.wait(300)
        # расклад под экранами тот же, цель серии на №5 видна, а «Пауза», «Домой» и «Подсказка» под ней нажимаются
        need(await g.scr() is None and (await g.st())['card'] is None and (await g.st())['lvl'] == 5, f'{at}: экран не закрылся'); await c.close()
    await asyncio.gather(*[one(w, h, l, i % 2 == 1) for i, (w, h, l) in enumerate((w, h, l) for w, h in FIVE for l in ('ru', 'en'))])
MARKS2 = (BEST % 10).replace('h:0}', 'h:1}').replace("marks:{first:'2026-12-01'}", 'marks:{}')
async def s_names(b, e):
    """ST-08, Q-02: карточка победы называет каждый новый знак, а не «Новых знаков: 2», в пяти окнах на двух языках; в низком окне расчёт очков сворачивается, названия и главная кнопка остаются"""
    T = {'ru': ('Первая победа', 'Своим умом', 'Новых', 'Пары '), 'en': ('First win', 'On your own', 'New badges', 'Pairs ')}
    async def one(w, h, lang, cut):
        a, o, count, rows = T[lang]; at = f'{w}×{h} {lang}'; g, c = await opened(b, e, w, h, q=f'?level=10&lang={lang}', ls=MARKS2); await whole(g); await g.wait(500); t = await g.text(); bad = await g.p.evaluate(OVER)
        need(a in t and o in t and count not in t, f'{at}: знаки не названы: {t}'); need(not bad, f'{at}: {bad[:3]}'); need(await g.ev("document.querySelectorAll('#g-card .news-t').length") >= 2, f'{at}: наград меньше двух')
        r = await g.ev("(()=>{const b=document.querySelector('#g-card [data-act=\"next\"]').getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight&&b.height>=43.5})()"); need(r, f'{at}: главная кнопка за краем')
        if cut is not None: need((rows in t) != cut, f'{at}: расчёт очков {"не свёрнут" if cut else "свёрнут"}: {t}')
        await c.close()
    await asyncio.gather(*[one(w, h, l, None) for w, h in FIVE for l in ('ru', 'en')], one(568, 300, 'ru', True), one(568, 300, 'en', True), one(412, 915, 'ru', False), one(1280, 800, 'en', False))

async def s_s1fix(b, e):
    """Замечания проверки этапа 1: «Заново» на втором поле не обнуляет расход помощи попытки; dead_end пишется один раз и после перезагрузки; повтор начинается с board_start; перемешивать одну пару нечего; сбитый срок очереди не запирает отправку"""
    # 1. №18, два поля: на втором две отмены, «Заново» поля, победа — в board_win возвраты на месте
    g, c = await opened(b, e, 390, 844, q='?level=18', ls=BEST % 18); need(await g.ev(PART) == 0, 'у №18 не два поля'); await g.solve(); await g.until(PART + '===1', what='второе поле'); await g.wait(500)
    for _ in range(2): await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]')); await g.wait(350); await g.act('undo'); await g.wait(350)
    await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]')); await g.wait(350)
    run = await g.ev('__tiles.cur().id'); await g.wait(500); await g.act('menu'); await g.until("__tiles.card()!==null", what='меню'); await g.act('restart'); await g.wait(800); await g.act('restart'); await g.wait(500)
    need(await g.ev(PART) == 1 and await g.ev('__tiles.state().prev===null') and await g.ev('__tiles.cur().id') == run, '«Заново» не перезапустило второе поле той же попытки')
    need(await g.ev('[__tiles.cur().u,__tiles.cur().r]') == [2, 2], 'расход обнулился: ' + str(await g.ev('[__tiles.cur().u,__tiles.cur().r]'))); await g.reload(); need(await g.ev('[__tiles.cur().u,__tiles.cur().r]') == [2, 2], 'расход не пережил перезагрузку')
    await g.solve(); await g.won(); ev = await logs(g); w = [x for x in ev if x['e'] == 'board_win']; u = [x for x in ev if x['e'] == 'help_used' and x['kind'] == 'undo']
    need(len(w) == 1 and w[0]['no_returns'] is False and w[0]['returns'] == 2 and w[0]['steps_rewound'] == 2 and len(u) == 2, f'board_win {w} при отменах {len(u)}'); await c.close()
    # 2. тупик: событие одно, перезагрузка его не повторяет; отмена и тот же тупик снова — тоже одно
    g, c = await opened(b, e, ls=BEST % 30, q='?level=30'); mv = await g.ev(STUCK.replace('s.cap===2&&PURE.slotSaves(s,3,20000)===want', 'true') + '(0)'); need(mv, 'нет остановки на №30'); await g.ev('__tiles.play(' + json.dumps(mv) + ')'); await g.until("__tiles.card()==='stuck'", 4000, 'ходов нет')
    need(len([x for x in await logs(g) if x['e'] == 'dead_end']) == 1, 'dead_end не один'); await g.reload(); await g.until("__tiles.card()==='stuck'", 4000, 'ходов нет после перезагрузки')
    need(len([x for x in await logs(g) if x['e'] == 'dead_end']) == 1, 'перезагрузка повторила dead_end'); await c.close()
    # 3. повтор из «Пути» начинается с board_start
    g, c = await opened(b, e, 390, 844, q='?level=18', ls=BEST % 18); await g.act('path'); await g.wait(450); await g.p.click('#scr [data-n="10"]'); await g.wait(600); need((await g.st())['mode'] == 'again', 'повтор не открылся')
    ev = [x for x in await logs(g) if x['mode'] == 'again']; need([x['e'] for x in ev][:2] == ['board_start', 'replay_start'] and ev[0]['n'] == 10 and ev[0]['first'] is False, 'повтор без board_start: ' + str([x['e'] for x in ev])); await c.close()
    # 4. на поле одна пара: перемешивать нечего, расход не записан
    g, c = await opened(b, e, ls=BEST % 7, q='?level=7'); await g.ev(LAST); await g.wait(300); n0 = await g.ev('__tiles.state().shuffles'); await g.act('shuffle'); await g.wait(600); t = await g.text('#g-tip')
    need('Перемешивать нечего' in t and await g.ev('__tiles.state().shuffles') == n0, 'одна пара перемешалась: ' + t); ev = await logs(g)
    need(not [x for x in ev if x['e'] == 'help_used' and x['kind'] == 'shuffle'] and [x for x in ev if x['e'] == 'shuffle_failed' and x.get('same')], 'перемешивание одной пары записано расходом'); await c.close()
    # 5. срок очереди на год вперёд (часы переводили): отправка идёт
    c = await b.new_context(viewport={'width': 375, 'height': 812}); got = []
    async def on(route): got.extend(json.loads(route.request.post_data or '{"events":[]}')['events']); await route.fulfill(status=200, body='{"ok":true}')
    await c.route(lambda u: u.split('?')[0].endswith('/s1hold'), on); g, _ = await opened(b, e, q='?level=3&sink=/s1hold', ls="{'tiles-out-hold':String(Date.now()+365*864e5)}", ctx=c)
    await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]')); await g.wait(1800); need(float(await g.ls('tiles-out-hold')) > 1e12, 'срок не лежит в хранилище'); await g.reload(); await g.wait(1500); need(got, 'сбитый срок запер очередь'); await c.close()
# ---------- этап 2 ТЗ 3.2: правила и данные ----------
GOAL_T = "Цель по желанию"
EVS = "JSON.parse(localStorage.getItem('tiles-log')||'[]')"
AIM = """()=>{const o=[],W=innerWidth,H=innerHeight,box=e=>e.getBoundingClientRect(),tip=document.querySelector('#g-tip .tip');if(!tip)return {o:['нет подсказки'],text:''};
 const R=box(tip.querySelector('rect')),tx=[...tip.querySelectorAll('text')];
 if(R.left<-.5||R.top<-.5||R.right>W+.5||R.bottom>H+.5)o.push('полоса за краем окна');
 for(const t of tx){const r=box(t);if(r.left<R.left-1||r.right>R.right+1||r.top<R.top-1||r.bottom>R.bottom+1)o.push('текст вышел из полосы');if(+t.getAttribute('font-size')<14)o.push('мелко')}
 for(const a of ['home','menu','hint','undo']){const b=document.querySelector('#g-frame [data-act="'+a+'"]');if(!b){o.push('нет кнопки '+a);continue}const r=box(b.querySelector('.b-face,circle,rect')||b),x=r.left+r.width/2,y=r.top+r.height/2,hit=document.elementFromPoint(x,y),on=hit&&hit.closest('[data-act]');
  if(!r.width||!on||on.dataset.act!==a)o.push('кнопка '+a+' закрыта');if(Math.min(r.right,R.right)-Math.max(r.left,R.left)>1&&Math.min(r.bottom,R.bottom)-Math.max(r.top,R.top)>1)o.push('полоса лежит на кнопке '+a)}
 for(const t of document.querySelectorAll('.tile .t-face')){const r=box(t);if(Math.min(r.right,R.right)-Math.max(r.left,R.left)>1&&Math.min(r.bottom,R.bottom)-Math.max(r.top,R.top)>1){o.push('полоса лежит на плитке');break}}
 return {o,text:tx.map(t=>t.textContent).join(' ')}}"""
AIM_WIN = ((320, 568), (360, 640), (375, 667), (375, 812), (390, 844), (412, 915), (768, 1024), (568, 300), (844, 390), (1280, 800))
async def s_wsfail(b, e):
    """WS-06, UI-01, WS-05: иллюстрации мастерской не грузятся (404, затем обрыв сети) — на открытой мастерской нет потока запросов и перерисовок, стоит базовый вид с сообщением, «Играть» работает, после возврата сети сцена полная"""
    for kind in ('404', 'abort'):
        c = await b.new_context(viewport={'width': 390, 'height': 844}); n = {'q': 0, 'on': True}
        def handler(n, kind):
            async def on(route):
                if not n['on']: return await route.continue_()
                n['q'] += 1
                await (route.fulfill(status=404, body='') if kind == '404' else route.abort('internetdisconnected'))
            return on
        await c.route(lambda u: '/ws/' in u and u.split('?')[0].endswith('.webp'), handler(n, kind))
        g, _ = await opened(b, e, 390, 844, ls=BEST % 6, home=True, ctx=c); need(await g.scr() == 'home', kind + ': открыта не мастерская')
        await g.ev("window.__n=0;new MutationObserver(()=>window.__n++).observe(document.getElementById('scr'),{childList:true});0")
        await g.wait(3000); files = len(await g.ev("Object.keys(__tiles.ws().files)")); draws = await g.ev('window.__n')
        need(0 < n['q'] <= 3 * files and draws <= 2, f'{kind}: за 3 с запросов {n["q"]} при {files} файлах (загрузчик, сцена и одна перерисовка — не больше трёх на файл), перерисовок {draws}')
        need(await g.ev("!!document.querySelector('#scr .ws-msg')&&!!document.querySelector('#scr svg.ws-off')&&__tiles.ws().bad"), kind + ': нет базового вида с сообщением')
        await g.wait(2600); need(n['q'] <= 5 * files, f'{kind}: после первого повтора (5 с) запросов {n["q"]} при {files} файлах')
        await g.tap('play'); await g.wait(300); need(await g.scr() is None and (await g.st())['n'] > 0, kind + ': «Играть» не открыла расклад')
        n['on'] = False; await g.click('#g-frame [data-act="home"]'); await g.wait(450); need(await g.scr() == 'home', kind + ': мастерская не открылась снова')
        await g.until("!document.querySelector('#scr svg.ws-off')&&!document.querySelector('#scr .ws-msg')&&!__tiles.ws().bad", what=kind + ': сцена после возврата сети')
        await c.close()
async def s_q18(b, e):
    """Q-18, UI-03, UI-06: над полем нет прежних ссылок; у полки, действий, «Домой» и «Паузы» есть видимые подписи не мельче 14 (360×640, 412×915, 320×568, два языка); совет не сдвигает плитки"""
    LOOK = """(()=>{const F=document.getElementById('g-frame'),vis=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0},o={};
      o.old=F.querySelectorAll('[data-act="path"],[data-act="panno"],[data-act="day"],[data-act="awards"]').length;
      o.cap=[...F.querySelectorAll('.cap-l')].filter(vis).map(e=>e.textContent);
      o.acts=['undo','hint','shuffle','home','menu'].map(a=>{const b=F.querySelector('[data-act="'+a+'"]'),t=b&&[...b.querySelectorAll('text')].filter(vis)[0],r=b&&b.getBoundingClientRect();return [a,b?b.getAttribute('aria-label'):null,t?t.textContent:null,t?+t.getAttribute('font-size'):0,r?Math.round(Math.min(r.width,r.height)):0]});
      o.pos=[...document.querySelectorAll('.tile')].map(e=>{const r=e.getBoundingClientRect();return Math.round(r.left)+','+Math.round(r.top)}).join(';');return o})()"""
    async def one(w, h, lang):
        g, c = await opened(b, e, w, h, q=f'?level=6&lang={lang}', ls=BEST % 6); at = f'{w}×{h} {lang}'; await g.settled(); r = await g.ev(LOOK)
        need(r['old'] == 0, f'{at}: над полем остались прежние ссылки'); need(len(r['cap']) == 1 and r['cap'][0], f'{at}: у полки нет подписи')
        for a, name, text, fs, side in r['acts']: need(name and text and fs >= 14 and side >= 44, f'{at}: у кнопки {a} нет видимой подписи, она мельче 14 или зона меньше 44: {[name, text, fs, side]}')
        need(len({x[2] for x in r['acts']}) == 5, f'{at}: подписи кнопок не различаются')
        await g.click('#g-frame [data-act="hint"]'); await g.until('!!__tiles.tip()', what='совет после «Подсказки»'); await g.wait(350); await g.settled(); r2 = await g.ev(LOOK); need(r2['pos'] == r['pos'], f'{at}: подсказка сдвинула плитки'); await c.close()
    await asyncio.gather(*[one(w, h, l) for w, h in ((360, 640), (412, 915), (320, 568)) for l in ('ru', 'en')])
async def s_q21(b, e):
    """Q-21, CH-01…03: на победе №10 виден анонс главы; «Играть №11» открывает поле в палитре «Гжель» с пустым панно 5×3 в подсказке, ничего закрывать не надо"""
    g, c = await opened(b, e, 390, 844, q='?level=10', ls=BEST % 10); need(await g.ev("document.documentElement.dataset.theme") == 'pech', 'на №10 не базовая палитра')
    await whole_b(g); await g.wait(1300); need('Гжель' in await g.text(), 'на победе №10 нет анонса главы «Гжель»')
    await g.click('#g-card [data-act="next"]'); await g.wait(900); st = await g.st()
    need(st['lvl'] == 11 and st['card'] is None and await g.scr() is None, f'после «Играть №11» не поле №11: {st}')
    need(await g.ev("document.documentElement.dataset.theme") == 'gzhel', 'на №11 не палитра «Гжель»')
    r = await g.ev("(()=>{const t=document.querySelector('#g-tip .tip');return t?[t.textContent,t.querySelectorAll('rect.pn-c').length]:null})()")
    need(r and 'Гжель' in r[0] and r[1] == 15, f'на №11 нет названия главы и пустого панно 5×3: {r}')
    p = await prog(g); need(1 in p['seen']['ch'], 'глава не отмечена показанной'); await g.tile((await g.ev("PURE.solve(__tiles.state(),20000).moves[0].a"))); await g.wait(200); need((await g.st())['card'] is None, 'первое нажатие на №11 не дошло до поля'); await c.close()
async def s_q22(b, e):
    """Q-22, CH-04: на №11 «Яркие плитки» дают базовые плитки на синем столе, выбор переживает перезапуск"""
    V = "(()=>{const s=getComputedStyle(document.documentElement);return [s.getPropertyValue('--t-face').trim(),s.getPropertyValue('--g-bg').trim(),document.documentElement.dataset.theme,document.documentElement.dataset.tiles||'']})()"
    g, c = await opened(b, e, 390, 844, q='?level=5', ls=BEST % 5); base = await g.ev(V); await c.close()
    g, c = await opened(b, e, 390, 844, q='?level=11', ls=BEST % 11); v0 = await g.ev(V); need(v0[2] == 'gzhel' and v0[0] != base[0] and v0[1] != base[1], f'№11 без «Гжели»: {v0} против {base}')
    await g.act('settings'); await g.wait(400); need(await g.scr() == 'settings', 'настройки не открылись'); await g.tap('bright'); await g.wait(300); v1 = await g.ev(V)
    need(v1[0] == base[0] and v1[1] == v0[1] and v1[2] == 'gzhel' and await g.ls('tiles-bright') == 'on', f'«Яркие плитки»: плитки не базовые или стол не синий: {v1}')
    need(await g.ev("document.querySelector('#scr [data-scr=\"bright\"]').getAttribute('aria-pressed')") == 'true', 'переключатель не отмечен')
    await g.reload(); v2 = await g.ev(V); need(v2 == v1 and (await g.st())['lvl'] == 11, f'после перезапуска выбор не сохранён: {v2}'); await c.close()
async def s_q26(b, e):
    """Q-26, UI-08: «Играть №…» во время показа награды — двойное нажатие открывает ровно одно следующее поле, награда сохранена; то же при сокращении движения"""
    for calm in (False, True):
        c = await b.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce' if calm else 'no-preference')
        g, _ = await opened(b, e, 390, 844, q='?level=3', ls=BEST % 3, ctx=c); await whole_b(g); await g.wait(380)
        moving = await g.ev("!!document.querySelector('#g-card svg.ws-in')"); need(moving != calm, f'сокращение движения {calm}: показ шага {"идёт" if moving else "не идёт"}')
        q = await g.ev(f"({PT})('#g-card [data-act=\"next\"]')"); await g.p.mouse.dblclick(*q); await g.wait(900); st = await g.st(); p = await prog(g)
        need(st['lvl'] == 4 and st['card'] is None, f'сокращение движения {calm}: после двойного нажатия не №4: {st}')
        need('3' in p['best'] and '4' not in p['best'] and 'lamp' in p['seen']['ws'], f'сокращение движения {calm}: награда №3 не сохранена: {p["seen"]}'); await c.close()
PURE_GIFTS = True
async def s_q33(b, e):
    """Q-33, WS-12, WS-05: начисления в вариантах А и Б совпадают; выбор занавесок можно отложить, сделать позже в мастерской и поменять, игра от него не зависит"""
    res = []
    for flag in ('', '&flags=ws:a'):
        g, c = await opened(b, e, 390, 844, q='?level=5' + flag, ls=BEST % 5); await (whole(g) if flag else whole_b(g)); await g.wait(500); p = await prog(g)
        res.append(json.dumps([p['best']['5']['s'], sorted(p['marks']), sorted(p['hard']), p['next'], p['decor'], PURE_GIFTS and await g.ev('JSON.stringify(PURE.gifts(PURE.readProgress(JSON.parse(localStorage.getItem("tiles-progress")))))')]))
        if flag: await c.close()
        else: keep = (g, c)
    need(res[0] == res[1], f'начисления в вариантах А и Б разные: {res}'); g, c = keep
    need(await g.ev("document.querySelectorAll('#g-card [data-act^=curt]').length") == 2, 'на победе №5 нет двух занавесок'); await g.click('#g-card [data-act="next"]'); await g.wait(800)
    st = await g.st(); need(st['lvl'] == 6 and st['card'] is None and (await prog(g))['decor']['curtains'] == 0, f'«Играть №6» без выбора занавесок не открыла №6: {st}')
    await g.click('#g-frame [data-act="home"]'); await g.wait(450); need(await g.scr() == 'home', 'мастерская не открылась')
    HOT = "(()=>{const e=document.querySelector('#scr .ws-hot');if(!e)return null;const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,Math.min(r.width,r.height)]})()"
    q = await g.ev(HOT); need(q and q[2] >= 44, f'в сцене нет окна для выбора занавесок или оно меньше 44: {q}')
    for want in (1, 2):
        await g.p.mouse.click(q[0], q[1]); await g.wait(250); need((await prog(g))['decor']['curtains'] == want and await g.ev(f"!!document.querySelector('#scr svg.ws image[href*=\"window-{want}\"]')"), f'занавески {want} не выбраны или не видны в сцене')
    need(not await g.ev("!!document.querySelector('#scr .home-curt')"), 'на главном экране остался ряд кнопок занавесок')
    await g.tap('settings'); await g.wait(420); await g.tap('curt'); await g.wait(250); need((await prog(g))['decor']['curtains'] == 0, 'в настройках занавески не меняются'); await g.p.keyboard.press('Escape'); await g.wait(420)
    await g.tap('play'); await g.wait(300); need(await g.scr() is None and (await g.st())['lvl'] == 6, 'после выбора занавесок игра не продолжается'); await c.close()
async def s_ws11(b, e):
    """WS-11: первый экран — мастерская, поэтому при запуске запрошена только её исходная стена; иллюстрации шага карточки победы — не раньше половины первого расклада; к карточке победы они уже есть"""
    c = await b.new_context(viewport={'width': 390, 'height': 844}); seen = []; c.on('request', lambda r: seen.append(r.url.split('/')[-1]) if '/ws/' in r.url else None)
    g, _ = await opened(b, e, 390, 844, ctx=c); await g.wait(900); base = len(seen); need((await g.st())['lvl'] == 1 and 0 < base <= 4 and all(x.endswith('-0.webp') for x in seen), f'при первом запуске запрошена не только исходная стена: {seen[:6]}')
    moves = await g.ev('PURE.solve(__tiles.state(),20000).moves'); pairs = [m for m in moves if m['t'] == 'pair']; first = None
    for i, m in enumerate(moves):
        await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a']))
        if len(seen) > base and first is None: first = sum(1 for x in moves[:i + 1] if x['t'] == 'pair')
    need(first is not None and first * 2 >= len(pairs), f'иллюстрации запрошены после {first} пар из {len(pairs)}: раньше половины или никогда')
    await g.won(b=True); await g.until("!document.querySelector('#g-card svg.ws-off')", what='сцена на карточке победы'); await c.close()
async def s_back2(b, e):
    """UI-17, UI-14: «Назад» возвращает фокус на кнопку, которой ушли; настройки из паузы возвращают в паузу; перенос подтверждается после перезагрузки, строка с переносами читается, выбор партии показан только когда нужен"""
    g, c = await opened(b, e, 390, 844, ls=BEST % 12, home=True); await g.wait(400); await g.p.keyboard.press('Tab')
    F = "(()=>{const a=document.activeElement;return a?(a.dataset.scr||a.dataset.act||a.className):null})()"
    for k in ('path', 'awards', 'settings'):
        await g.ev(f"document.querySelector('#scr [data-scr=\"{k}\"]').focus();0"); await g.p.keyboard.press('Enter'); await g.wait(450); need(await g.scr() == k, f'клавиатурой не открылся {k}')
        await g.p.keyboard.press('Escape'); await g.wait(450); need(await g.scr() == 'home' and await g.ev(F) == k, f'после «Назад» из {k} фокус на {await g.ev(F)}')
    await g.ev("document.querySelector('#scr [data-scr=\"settings\"]').focus();0"); await g.p.keyboard.press('Enter'); await g.wait(450); await g.ev("document.querySelector('#scr [data-scr=\"move\"]').focus();0"); await g.p.keyboard.press('Enter'); await g.wait(450)
    need(await g.scr() == 'move', 'перенос не открылся'); line = await g.ev("document.getElementById('mv-out').value")
    await g.p.keyboard.press('Escape'); await g.wait(450); need(await g.scr() == 'settings' and await g.ev(F) == 'move', f'после «Назад» из переноса фокус на {await g.ev(F)}'); await c.close()
    # пауза → настройки → «Назад»: снова пауза (мышью)
    g, c = await opened(b, e, 390, 844, q='?level=6', ls=BEST % 6); await g.act('menu'); await g.wait(400); await g.click('#g-card [data-act="settings"]'); await g.wait(450); need(await g.scr() == 'settings', 'настройки из паузы не открылись')
    await g.tap('close'); await g.wait(450); st = await g.st(); need(await g.scr() is None and st['card'] == 'menu', f'из настроек вернулись не в паузу: {st}'); await c.close()
    # своя же строка: ничего не изменится и выбора нет; строка, разбитая переносами, читается; после переноса видно подтверждение
    g, c = await opened(b, e, 390, 844, q='?level=18', ls=BEST % 18); m0 = await g.ev('PURE.solve(__tiles.state(),20000).moves[0]'); await (g.pair(m0['a'], m0['b']) if m0['t'] == 'pair' else g.shelf(m0['a'])); await g.wait(1300)
    await g.act('settings'); await g.wait(420); await g.tap('move'); await g.wait(420); own = await g.ev("document.getElementById('mv-out').value")
    await g.ev(f"document.getElementById('mv-in').value={json.dumps(own)};0"); await g.tap('check'); await g.wait(300)
    need(await g.ev("!document.querySelector('#scr [data-scr=\"mine\"]')&&!!document.querySelector('#scr [data-scr=\"apply\"]')"), 'своя строка: показан выбор начатой партии, хотя ничего не меняется'); await c.close()
    cut = '\n'.join(line[i:i + 60] for i in range(0, len(line), 60)) + ' \n'
    g, c = await opened(b, e, 390, 844); await g.act('settings'); await g.wait(420); await g.tap('move'); await g.wait(420); await g.ev(f"document.getElementById('mv-in').value={json.dumps(cut)};0"); await g.tap('check'); await g.wait(300)
    need(await g.ev("!!document.querySelector('#scr [data-scr=\"apply\"]')"), 'строка с переносами не прочитана: ' + await g.ev("document.querySelector('#scr .mv-msg').textContent"))
    await g.tap('apply'); await g.wait(1200); t = await g.ev("(document.querySelector('#scr .mv-msg')||{}).textContent||''")
    need(await g.scr() == 'move' and ('перенесён' in t), f'после переноса нет подтверждения: экран {await g.scr()}, текст «{t}»'); p = await prog(g); need(len(p['best']) == 11, f'прогресс не перенесён: {len(p["best"])}')
    # в строке была начатая партия №12: «Назад» ведёт к ней (без партии — в мастерскую)
    await g.p.keyboard.press('Escape'); await g.wait(450); st = await g.st(); need(await g.scr() is None and st['lvl'] == 12 and st['card'] is None, f'из подтверждения не вернулись к перенесённой партии: {await g.scr()}, {st}'); await c.close()
async def s_homefit(b, e):
    """UI-15, UI-01: мастерская на матрице окон (320…1920 × 480…1200 и широкие от 520×320), два языка, начало и середина пути: ничего не обрезано и не за краем, цель читается целиком, кнопки не меньше 44, без прокрутки, окно сцены для занавесок не меньше 44"""
    SIZES = [(w, h) for w in (320, 344, 360, 390, 412, 480, 600, 768, 820) for h in (480, 568, 640, 740, 915, 1180) if h >= w] + [(w, h) for w in (520, 568, 667, 740, 844, 932, 1024, 1280, 1440, 1920) for h in (320, 360, 390, 430, 600, 800, 1080) if w > h]
    LOOK = """()=>{const o=[],S=document.getElementById('scr'),g=S.querySelector('.home-goal'),h=S.querySelector('.ws-hot');
      /* ниже границы (вертикальный вид ниже 480, широкий уже 520) экран листается: это расчёт P.homeBox, там край окна не проверяется */
      const low=PURE.homeBox(innerWidth,innerHeight,20).scroll;if(!low&&S.scrollHeight>S.clientHeight+1)o.push('экран листается на '+(S.scrollHeight-S.clientHeight));if(S.scrollWidth>S.clientWidth)o.push('горизонтальная прокрутка');
      if(g)for(const e of [g,...g.children])if(e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1)o.push('цель обрезана: '+e.textContent.slice(0,24));
      if(h){const r=h.getBoundingClientRect();if(Math.min(r.width,r.height)<44)o.push('окно сцены '+Math.round(Math.min(r.width,r.height)))}
      const w=S.querySelector('svg.ws').getBoundingClientRect();if(Math.min(w.width,w.height)<150)o.push('сцена '+Math.round(Math.min(w.width,w.height)));
      for(const b of S.querySelectorAll('button')){const r=b.getBoundingClientRect();if(r.width&&(r.left<3.5||r.right>innerWidth-3.5||(!low&&(r.top<3.5||r.bottom>innerHeight-3.5))))o.push('кнопка у края: '+(b.textContent||b.dataset.scr).slice(0,16))}
      return o}"""
    async def one(lang, n):
        g, c = await opened(b, e, 390, 844, q=f'?lang={lang}', ls=(BEST % n) if n > 1 else None, home=True); bad = []; need(await g.scr() == 'home' or n == 1, f'{lang} №{n}: мастерская не открыта')
        if await g.scr() != 'home': await g.click('#g-frame [data-act="home"]'); await g.wait(450)
        for w, h in SIZES:
            await g.p.set_viewport_size({'width': w, 'height': h}); await g.settled([w, h])
            r = await g.p.evaluate(LOOK) + await g.p.evaluate(OVER) + await g.p.evaluate(FIT, None); bad.extend(f'{w}×{h} {lang} №{n}: {x}' for x in r[:2])
        if n > 5: need(await g.ev("!!document.querySelector('#scr .ws-hot')"), f'{lang} №{n}: нет окна для занавесок')
        need(not bad, f'{len(bad)}: ' + '; '.join(bad[:6])); await c.close()
    await asyncio.gather(*[one(l, n) for l in ('ru', 'en') for n in (1, 6, 14)])
async def s_ui7(b, e):
    """UI-07, UI-12: метка нового достижения стоит у «Наград» и в подразделе «Достижения»; другой раздел её не снимает, просмотр наград снимает; плитка сводки ведёт к своему подразделу"""
    g, c = await opened(b, e, 390, 700, q='?level=5', ls=BEST % 5); await whole_b(g); await g.wait(500); need((await prog(g))['fresh'], 'после победы с достижениями нет отметки о новых наградах')
    await g.click('#g-card .b-home, #g-card [data-act="home"]'); await g.wait(500); need(await g.scr() == 'home', f'мастерская не открылась: {await g.scr()}')
    DOT = "!!document.querySelector('#scr [data-scr=\"awards\"] .dot')"; need(await g.ev(DOT), 'у «Наград» нет метки')
    for k in ('path', 'settings'):
        await g.tap(k); await g.wait(420); need(await g.scr() == k, f'{k} не открылся'); await g.p.keyboard.press('Escape'); await g.wait(420); need(await g.scr() == 'home' and await g.ev(DOT), f'раздел {k} снял метку у «Наград»')
    await g.tap('awards'); await g.wait(450); r = await g.ev("[...document.querySelectorAll('#scr .sec')].map(s=>[s.id,!!s.querySelector('.sec-h .dot')])"); dots = [x[0] for x in r if x[1]]
    need(len(dots) == 1, f'метка должна стоять в одном подразделе — «Достижения»: {r}')
    tiles = await g.ev("[...document.querySelectorAll('#scr .sum4 [data-scr=go]')].map(b=>b.dataset.to)"); need(len(tiles) == 4, f'в сводке не четыре плитки: {tiles}')
    for to in tiles:
        await g.ev("document.getElementById('scr').scrollTop=0;0"); await g.click(f'#scr .sum4 [data-to="{to}"]'); await g.wait(500)
        ok = await g.ev(f"(()=>{{const t=document.getElementById({json.dumps(to)})||document.querySelector('#scr [id$='+{json.dumps(json.dumps(to))}+']');if(!t)return 'нет раздела';const r=t.getBoundingClientRect(),S=document.getElementById('scr');return r.top>=-2&&r.top<innerHeight*.6||S.scrollTop+S.clientHeight>=S.scrollHeight-2?'':'раздел не в начале окна: '+Math.round(r.top)}})()"); need(not ok, f'плитка сводки «{to}»: {ok}')
    await g.p.keyboard.press('Escape'); await g.wait(450); need(await g.scr() == 'home' and not await g.ev(DOT) and not (await prog(g))['fresh'], 'после просмотра наград метка не снята'); await c.close()
async def s_aim(b, e):
    """ST-09, CH-01 (замечание проверки): цель серии на №4 и №5 показана целиком и не закрывает «Домой», «Паузу», «Подсказку» и «Отмену» в десяти окнах на двух языках; кнопки под ней работают с первого нажатия"""
    async def one(w, h, n, lang):
        g, c = await opened(b, e, w, h, q=f'?level={n}&lang={lang}', ls=BEST % n); at = f'{w}×{h} №{n} {lang}'; r = await g.p.evaluate(AIM)
        want = ('Цель по желанию: ' + ('две пары' if n == 4 else 'три пары') + ' одной краски подряд') if lang == 'ru' else ('Optional goal: ' + ('two pairs' if n == 4 else 'three pairs') + ' of one colour in a row')
        need(r['text'].replace('  ', ' ') == want, f'{at}: цель показана не целиком: «{r["text"]}»'); need(not r['o'], f'{at}: {r["o"][:3]}')
        if lang == 'ru':
            await g.click('#g-frame [data-act="hint"]'); await g.wait(250); s = await g.st(); need(s['tip'] and s['tip']['k'] == 'hint', f'{at}: «Подсказка» под целью не сработала с первого нажатия: {s["tip"]}')
            await g.click('#g-frame [data-act="menu"]'); await g.wait(250); need((await g.st())['card'] == 'menu', f'{at}: «Пауза» не открылась с первого нажатия')
        await c.close()
    for n in (4, 5):
        for lang in ('ru', 'en'): await asyncio.gather(*[one(w, h, n, lang) for w, h in AIM_WIN])
async def s_s2fix(b, e):
    """Замечания проверки этапа 2а: первый эпизод без пар привязан к положению — после нажатия на плитку и паузы игра плитку не называет, а кнопка называет плитку из вопроса; перемешивание не возвращается отменой; оборванная запись прогресса восстанавливается из копии версии 2"""
    TWO = "(s0=>{const seen=new Set();let left=6000;const go=(s,path)=>{if(left--<=0)return null;const ps=PURE.pairs(s);if(!ps.length)return !PURE.cleared(s)&&PURE.twoPairs(s,20000).length?path:null;const k=s.gone.map(g=>+g).join('');if(seen.has(k))return null;seen.add(k);for(const p of ps){const r=go(PURE.pair(s,p[0],p[1]),[...path,p]);if(r)return r}return null};return go(s0,[])})(__tiles.state())"
    Q = 'Что отложить, чтобы открыть сразу две пары?'
    # 1. RK-02, RK-18
    g, c = await opened(b, e, 390, 844, q='?level=3', ls=BEST % 3); path = await g.ev(TWO); need(path is not None, 'на №3 нет положения с двумя парами за один перенос')
    for a, d in path: await g.pair(a, d); await g.wait(150)
    await g.until("__tiles.tip()&&__tiles.tip().k==='shelf'", 5000, 'вопрос о полке'); need(await g.text('#g-tip') == Q, 'нет вопроса: ' + await g.text('#g-tip'))
    two = await g.ev('PURE.twoPairs(__tiles.state(),20000)'); plain = await g.ev('PURE.shelfPlan(__tiles.state(),20000,0).a'); need(two and plain not in two, f'положение не то, что в замечании: ответ {two}, обычный совет {plain}')
    # игрок нажал на плитку: вопрос ушёл; через паузу игра снова спрашивает и плитку не называет
    wrong = await g.ev("(()=>{const s=__tiles.state(),two=PURE.twoPairs(s,20000);return s.tiles.map((t,i)=>i).find(i=>PURE.open(s,i)&&!s.shelf.includes(i)&&!two.includes(i))})()")
    await g.tile(wrong); await g.wait(200); need(not (await g.st())['tip'], 'вопрос остался после нажатия'); await g.wait(10500); s = await g.st()
    need(s['tip'] and s['tip']['k'] == 'shelf' and not s['tip'].get('ids') and await g.text('#g-tip') == Q, f'через паузу игра назвала плитку сама: {s["tip"]} · {await g.text("#g-tip")}')
    need(await g.ev('__tiles.cur().h||0') == 0 and len([x for x in await logs(g) if x['e'] == 'advice_shown']) == 1, 'повтор вопроса списал помощь или записан вторым советом')
    # перезагрузка: эпизод тот же — снова вопрос, а не точный совет
    await g.reload(); await g.until("__tiles.tip()&&__tiles.tip().k==='shelf'", 12000, 'вопрос после перезагрузки'); s = await g.st(); need(not s['tip'].get('ids') and await g.text('#g-tip') == Q, f'после перезагрузки игра назвала плитку: {s["tip"]}')
    # кнопка «Подсказка» называет плитку из ответа на вопрос
    await g.act('hint'); await g.wait(300); s = await g.st(); need(s['tip'] and s['tip'].get('ids') and s['tip']['ids'][0] in two and await g.ev('__tiles.cur().h') == 1, f'совет по кнопке спорит с вопросом: {s["tip"]}, ответ {two}')
    await g.shelf(s['tip']['ids'][0]); await g.until("__tiles.tip()&&__tiles.tip().k==='quiz'", 3000, 'ответ на вопрос'); need(await g.text('#g-tip') == 'Верно: открылись две пары', await g.text('#g-tip'))
    # эпизод кончился: в следующем положении без пар игра советует как обычно
    need(json.loads(await g.ls('tiles-learn'))['selfPick'] != 1 and isinstance(json.loads(await g.ls('tiles-learn'))['selfPick'], str), 'эпизод не привязан к положению'); await c.close()
    # 2. ST-01: «Перемешать» и «Отмена» — расход остаётся: две звезды нельзя превратить в три, в board_win одно перемешивание
    g, c = await opened(b, e, 390, 844, q='?level=6', ls=BEST % 6); await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]')); await g.wait(350); await g.act('shuffle'); await g.wait(900)
    need(await g.ev('__tiles.state().shuffles') == 1, 'не перемешалось'); await g.act('undo'); await g.wait(500); need(await g.ev('__tiles.state().shuffles') == 0 and await g.ev('__tiles.cur().xf') == 1, 'отмена вернула расход перемешивания')
    await g.reload(); need(await g.ev('__tiles.cur().xf') == 1, 'расход не пережил перезагрузку'); await g.solve(); await g.won(); w = [x for x in await logs(g) if x['e'] == 'board_win'][-1]; r = (await prog(g))['best']['6']
    need(w['shuffles'] == 1 and w['stars'] == 1 and r['s'] == 1 and 'Для двух звёзд — без перемешивания' in await g.text(), f'перемешивание стёрто отменой: {w["shuffles"]} · {w["stars"]}★ · {await g.text()}'); await c.close()
    # 3. оборванная запись версии 3 при целой копии версии 2: прогресс из копии, оборванная строка отложена
    v2 = "(()=>{const best={};for(let i=1;i<13;i++)best[i]={p:300+i,s:1+i%3,t:50+i,d:'2026-12-20',h:0};return JSON.stringify({v:2,hard:{10:'2026-12-20'},best,pts:120,days:2,day:null,marks:{first:'2026-12-01'},fresh:0,last:{}})})()"
    cut = '{"v":3,"hard":{"10":"2026-12-20"},"best":{"1":{"p":30'
    g, c = await opened(b, e, 390, 844, ls="{'tiles-learn':{first:1,idle:1,level:12},'tiles-progress-v2':%s,'tiles-progress':%s}" % (v2, json.dumps(cut)), home=True)
    need(await g.ls('tiles-bad-progress') == cut, 'оборванная запись не отложена'); need(await g.scr() == 'home' and (await g.st())['lvl'] == 13, f'восстановленного игрока встречает не мастерская с №13: {await g.st()}')
    need('Играть №13' in await g.ev("document.querySelector('#scr .home-play').textContent"), 'главная кнопка не о №13'); await g.tap('play'); await g.wait(300); await g.solve(); await g.won()
    p = await prog(g); need(p['v'] == 3 and len(p['best']) == 13 and p['best']['5'] == {'p': 305, 's': 3, 't': 55, 'd': '2026-12-20', 'h': 0} and p['pts'] == 120 and p['next'] == 14 and '10' in p['hard'] and await g.ls('tiles-bad-progress') == cut, 'после победы прогресс не восстановлен: ' + str(p)[:300]); await c.close()
async def s_q10(b, e):
    """Q-10, ST-01…03: №3 без подсказок и перемешивания с одной отменой — две звезды и «Для трёх звёзд — без возвратов»; повтор без возвратов даёт три; победа с подсказкой звёзд не отнимает и уже полученную звезду не просит"""
    g, _ = await opened(b, e, 360, 640, q='?level=3', ls=BEST % 3); need(await g.ev('__tiles.cur().rv') == 4, 'новая партия не по правилам 4')
    await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]')); await g.wait(400); await g.act('undo'); await g.wait(500); await g.solve(); await g.won(); t = await g.text()
    need(await g.ev("document.querySelectorAll('#g-card .star.on').length") == 2 and 'Для трёх звёзд — без возвратов' in t, 'карточка: ' + t)
    bad = await g.p.evaluate(OVER); need(not bad, f'360×640 карточка: {bad[:3]}'); r = (await prog(g))['best']['3']; need(r['s'] == 2 and r['v'] == 4 and r['nr'] == 0 and r['p'] > 0, 'рекорд после отмены: ' + str(r))
    last = (await prog(g))['last']['main']; need(last['sc']['stars'] == 2 and last['sc']['miss'] == ['ret'] and last['goal'] == {'goal': 'star', 'to': 3, 'miss': ['ret']}, 'итог: ' + str(last)[:300])
    sc = [x for x in await logs(g) if x['e'] == 'score'][-1]; need(sc['stars'] == 2 and sc['rules_version'] == 4, 'событие счёта: ' + str(sc))
    # повтор без возвратов: три звезды, признак «без возвратов» появился, строки о недостающем нет
    await g.act('repeat'); await g.wait(700); await g.solve(); await g.won(); t = await g.text(); r2 = (await prog(g))['best']['3']
    need(r2['s'] == 3 and r2['nr'] == 1 and r2['p'] >= r['p'] and 'Для трёх звёзд' not in t and 'Для двух звёзд' not in t and await g.ev("document.querySelectorAll('#g-card .star.on').length") == 3, f'повтор: {r2} · {t}')
    # ещё повтор, с подсказкой: одна звезда на карточке, в прогрессе звёзды и счёт не уменьшились
    await g.act('repeat'); await g.wait(700); await g.act('hint'); await g.wait(300); await g.solve(); await g.won(); t = await g.text(); r3 = (await prog(g))['best']['3']
    need('Для двух звёзд' not in t and 'До панно' in t and await g.ev("document.querySelectorAll('#g-card .star.on').length") == 1 and r3['s'] == 3 and r3['p'] == r2['p'] and r3['nr'] == 1, f'с подсказкой: {r3} · {t}')

NOPAIR = "(s0=>{const seen=new Set();let left=4000;const go=(s,path)=>{if(left--<=0)return null;const ps=PURE.pairs(s);if(!ps.length)return !PURE.cleared(s)&&s.shelf.length<s.cap&&PURE.solve(s,20000).status==='solved'?path:null;const k=s.gone.map(g=>+g).join('');if(seen.has(k))return null;seen.add(k);for(const p of ps){const r=go(PURE.pair(s,p[0],p[1]),[...path,p]);if(r)return r}return null};return go(s0,[])})(__tiles.state())"
async def s_q30(b, e):
    """Q-30, RK-02: два автоматических совета о полке на №3 подсказок не списывают; в новой попытке явная подсказка записана и звёзды посчитаны по условиям"""
    g, _ = await opened(b, e, 390, 844, q='?level=3', ls=BEST % 3); path = await g.ev(NOPAIR); need(path is not None, 'на №3 нет положения без пар')
    for a, c in path: await g.pair(a, c); await g.wait(150)
    await g.until("__tiles.tip()&&__tiles.tip().k==='shelf'", 5000, 'первый совет о полке'); s = await g.st(); t = await g.text('#g-tip')
    need(not s['tip'].get('ids') and t in ('Пар нет. Выберите светлую плитку и отложите её на полку', 'Что отложить, чтобы открыть сразу две пары?'), 'первый эпизод называет плитку: ' + t)
    m = (await g.ev(STEP))[0]; need(m['t'] == 'shelf', 'решатель не откладывает'); await g.shelf(m['a']); await g.wait(300)
    if not await g.ev('PURE.pairs(__tiles.state()).length'):
        await g.until("__tiles.tip()&&__tiles.tip().k==='shelf'&&(__tiles.tip().ids||[]).length", 10000, 'второй совет о полке'); t = await g.text('#g-tip'); need('тложите' in t, 'второй совет: ' + t)
    need(await g.ev('__tiles.cur().h||0') == 0, 'автосовет списал подсказку'); await g.solve(); await g.won(); ev = await logs(g)
    auto = [x for x in ev if x['e'] == 'advice_shown' and x['by'] == 'auto']; need(len(auto) >= 1 and auto[0].get('kind') in ('self', 'question') and not [x for x in ev if x['e'] == 'help_used' and x['kind'] == 'hint'], 'советы: ' + str(auto))
    w = [x for x in ev if x['e'] == 'board_win'][-1]; need(w['hints'] == 0 and w['stars'] == 3, 'первая игра: ' + str({k: w[k] for k in ('hints', 'stars', 'shelf')}))
    await g.act('repeat'); await g.wait(700); await g.act('hint'); await g.wait(300); need(await g.ev('__tiles.cur().h') == 1, 'подсказка не записана'); await g.solve(); await g.won(); t = await g.text(); ev = await logs(g)
    w = [x for x in ev if x['e'] == 'board_win'][-1]; need(w['hints'] == 1 and w['stars'] == 1 and 'Для двух звёзд' not in t and 'До панно' in t and len([x for x in ev if x['e'] == 'help_used' and x['kind'] == 'hint']) == 1, f'вторая игра: {w["hints"]} {w["stars"]} · {t}')
    need((await prog(g))['best']['3']['s'] == 3, 'звёзды уменьшились')

async def s_q31(b, e):
    """Q-31, ST-04, ST-10: «Мельница → Снежинка → Ромб» — 40, «Снежинка → Мельница → Ромб» — 30 на одном остатке; три пары одной семьи — 50; подпись называет длину и «+10», множителя нет"""
    TAKE = "(f=>{const s=__tiles.state(),p=PURE.pairs(s).find(([a])=>s.tiles[a].face===f);return p||null})"; PTS = "+document.querySelector('#g-frame .stat .pts').textContent.replace(/\\D/g,'')"; LAB = "document.querySelector('#g-frame .stat').getAttribute('aria-label')"; out = []
    for order in ((26, 37, 7), (37, 26, 7)):
        g, c = await opened(b, e, 1280, 720, q='?level=4', ls=BEST % 4); need(await g.ev('__tiles.cur().deck') == 'm3:3:base:12:11', 'не та раздача №4: ' + await g.ev('__tiles.cur().deck')); seen = ''
        for f in order:
            p = await g.ev(TAKE + f'({f})'); need(p, f'нет открытой пары {f}'); await g.pair(*p); await g.wait(450); seen += ' ' + await g.text('#g-tip') + ' ' + await g.ev("document.querySelector('#g-frame .stat').textContent") + ' ' + await g.ev(LAB)
        out.append((await g.ev(PTS), await g.ev("__tiles.state().gone.map(x=>+x).join('')"), await g.ev(LAB))); need('×' not in seen and 'утро' not in seen.lower() and 'x3' not in seen.lower(), 'обещан множитель: ' + seen); await c.close()
    need(out[0][0] == 40 and out[1][0] == 30 and out[0][1] == out[1][1], f'очки: {out[0][0]} и {out[1][0]}'); need('Небо и узоры · серия 2 · +10' in out[0][2], 'подпись серии: ' + out[0][2])
    # три пары одной семьи подряд с начала расклада: 10 + 20 + 20
    THREE = "(()=>{const F=PURE.FAMILY,f=(s,p)=>F[s.tiles[p[0]].face],s=__tiles.state();for(const a of PURE.pairs(s)){const s1=PURE.pair(s,...a);for(const c of PURE.pairs(s1)){if(f(s1,c)!==f(s,a))continue;const s2=PURE.pair(s1,...c);for(const d of PURE.pairs(s2))if(f(s2,d)===f(s,a))return [a,c,d]}}return null})()"
    for n in (5, 6, 7, 8, 9):
        g, c = await opened(b, e, 1280, 720, q=f'?level={n}', ls=BEST % n); q = await g.ev(THREE)
        if not q: await c.close(); continue
        for p in q: await g.pair(*p); await g.wait(450)
        lab = await g.ev(LAB); st = await g.ev("document.querySelector('#g-frame .stat').textContent"); need(await g.ev(PTS) == 50 and 'серия 3 · +10' in lab and '3 +10' in st and '×' not in st, f'три пары семьи на №{n}: {await g.ev(PTS)} · {lab} · {st}'); await c.close(); return
    raise Fail('нет трёх пар одной семьи подряд на №5–9')

async def s_q32(b, e):
    """Q-32, ST-09: на №4 цель «серия из двух» показана и выполняется один раз; на раздаче без достижимой серии цель скрыта, а победа, звёзды и прогресс доступны"""
    g, c = await opened(b, e, 390, 844, q='?level=4', ls=BEST % 4); t = await g.text('#g-tip'); need('Цель по желанию: две пары одной краски подряд' in t, 'цель не показана: ' + t)
    run = await g.ev('__tiles.cur().id'); need(await g.ev('__tiles.learn.goalAt') == run + ':2', 'цель не записана')
    for a, d in await g.ev('PURE.seriesGoal(__tiles.state(),2).moves'): await g.pair(a, d); await g.wait(450)
    await g.until("__tiles.tip()&&__tiles.tip().text==='Цель выполнена: серия 2'", 3000, 'слова о выполненной цели'); need(await g.ev("(()=>{const e=document.querySelector('#g-tip .tile');return !!e&&e.classList.contains('g'+[4,2,1,3,6,5][__tiles.state().fam])&&!!e.querySelector('.t-side2')})()"), 'нет образца краски — плитки семьи с её торцом'); await g.reload(); await g.solve(); await g.won(); ev = [x for x in await logs(g) if x.get('run') == run]
    need(len([x for x in ev if x['e'] == 'series_goal_shown' and x['len'] == 2]) == 1 and len([x for x in ev if x['e'] == 'series_goal_done']) == 1, 'события цели: ' + str([x['e'] for x in ev if 'goal' in x['e']])); await c.close()
    # раздача без достижимой серии: шесть пар шести разных семей на поле №1, открытая как №4
    g, c = await opened(b, e, 390, 844, q='?level=4', ls=BEST % 4)
    part = await g.ev("""(()=>{const F=PURE.FAMILY,six=[0,1,2,3,4,5].map(f=>F.indexOf(f)),form=__tiles.state().form,part=PURE.dealParts(1,form,{})[0],kinds=[...new Set(part.faces)],ids=kinds.map(k=>part.faces.map((x,i)=>x===k?i:-1).filter(i=>i>=0)),cuts=[[0,1,2,3],[0,2,1,3],[0,3,1,2]];
      for(const a of cuts)for(const b2 of cuts)for(const c2 of cuts){const faces=part.faces.slice();[a,b2,c2].forEach((cut,k)=>{faces[ids[k][cut[0]]]=faces[ids[k][cut[1]]]=six[2*k];faces[ids[k][cut[2]]]=faces[ids[k][cut[3]]]=six[2*k+1]});const q={...part,faces},s=PURE.startPart(q,2);if(PURE.solve(s,20000).status==='solved'&&!PURE.seriesGoal(s,2))return q}return null})()""")
    need(part, 'не собрать раздачу без серии'); n0 = len([x for x in await logs(g) if x['e'] == 'series_goal_shown']); await g.ev('__tiles.open(4,[' + json.dumps(part) + '])'); await g.wait(400)
    run = await g.ev('__tiles.cur().id'); t = await g.text('#g-tip'); need(GOAL_T not in t and not str(await g.ev('__tiles.learn.goalAt')).startswith(run), 'цель показана на раздаче без серии: ' + t)
    await g.solve(); await g.won(); ev = await logs(g); need(len([x for x in ev if x['e'] == 'series_goal_shown']) == n0 and not [x for x in ev if x['e'] == 'series_goal_done' and x.get('run') == run], 'событие цели на раздаче без серии')
    p = await prog(g); need(p['best']['4']['s'] == 3 and p['next'] == 5 and await g.ev("document.querySelectorAll('#g-card .star.on').length") == 3, 'победа без цели: ' + str(p['best'].get('4'))); await c.close()

async def s_rk18(b, e):
    """RK-18: вопрос «Что отложить, чтобы открыть сразу две пары?» задаётся только при безопасном ответе; верным считается любой подходящий перенос; другой ход ничего не отнимает"""
    TWO = "(s0=>{const seen=new Set();let left=6000;const go=(s,path)=>{if(left--<=0)return null;const ps=PURE.pairs(s);if(!ps.length)return !PURE.cleared(s)&&PURE.twoPairs(s,20000).length?path:null;const k=s.gone.map(g=>+g).join('');if(seen.has(k))return null;seen.add(k);for(const p of ps){const r=go(PURE.pair(s,p[0],p[1]),[...path,p]);if(r)return r}return null};return go(s0,[])})(__tiles.state())"
    for right in (True, False):
        g, c = await opened(b, e, 390, 844, q='?level=3', ls=BEST % 3); path = await g.ev(TWO); need(path is not None, 'на №3 нет положения с двумя парами за один перенос')
        for a, d in path: await g.pair(a, d); await g.wait(150)
        await g.until("__tiles.tip()&&__tiles.tip().k==='shelf'", 5000, 'вопрос о полке'); need(await g.text('#g-tip') == 'Что отложить, чтобы открыть сразу две пары?', 'нет вопроса: ' + await g.text('#g-tip'))
        ids = await g.ev('PURE.twoPairs(__tiles.state(),20000)'); other = await g.ev("(()=>{const s=__tiles.state(),two=PURE.twoPairs(s,20000);return s.tiles.map((t,i)=>i).filter(i=>PURE.open(s,i)&&!s.shelf.includes(i)&&!two.includes(i))})()")
        if not right and not other: await c.close(); continue
        await g.shelf(ids[0] if right else other[0]); await g.until("__tiles.tip()&&__tiles.tip().k==='quiz'", 3000, 'ответ на вопрос'); t = await g.text('#g-tip')
        need(t == ('Верно: открылись две пары' if right else 'Тоже ход. Сразу две пары открывала другая плитка'), 'ответ: ' + t); ev = await logs(g); sh = [x for x in ev if x['e'] == 'tile_shelved'][-1]
        need(sh.get('quiz') is right and await g.ev('__tiles.cur().h||0') == 0 and not [x for x in ev if x['e'] == 'help_used'] and [x for x in ev if x['e'] == 'advice_shown'][-1].get('kind') == 'question', f'запись ответа: {sh}')
        if right: need(await g.ev("new Set(PURE.pairs(__tiles.state()).map(([i])=>__tiles.state().tiles[i].face)).size") >= 2, 'двух пар не открылось'); await g.solve(); await g.won(); need((await prog(g))['best']['3']['s'] == 3, 'вопрос снизил звёзды')
        await c.close()

async def s_q17(b, e):
    """Q-12, Q-17, §15.2: чистый профиль — №1; возврат с начатой партией — её ход и прежние правила, прогресс перенесён с копией; возврат без партии — следующий номер; повтор переноса и запись старой вкладки ничего не начисляют; без места прежняя запись цела"""
    # 1. чистый профиль
    g, c = await opened(b, e); s = await g.st(); need(s['lvl'] == 1 and s['card'] is None and await g.ls('tiles-progress-v2') is None, 'чистый профиль: ' + str(s)); await c.close()
    # 2. записи сборки cf0fbe8: основная партия и повтор продолжаются с тех же ходов и по правилам 3
    F = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tests', 'fixtures', 'saves-cf0fbe8.json'))); main, again = F['main']['rec'], F['again']['rec']; lv = main['lvl']
    old = "(()=>{const best={};for(let i=1;i<%d;i++)best[i]={p:300+i,s:1+i%%3,t:50+i,d:'2026-12-20',h:i%%2};return {v:2,hard:{10:'2026-12-20'},best,pts:120,days:2,day:{d:'2026-12-22',p:90},marks:{first:'2026-12-01'},fresh:0,last:{}}})()" % lv
    ls = "{'tiles-learn':{first:1,idle:1,other:1,top:1,side:1,level:%d,series:1,selfPick:1,back:1,put:1},'tiles-progress':%s,'tiles-main':%s,'tiles-again':%s}" % (lv, old, json.dumps(json.dumps(main)), json.dumps(json.dumps(again)))
    g, c = await opened(b, e, 390, 844, ls=ls); s = await g.st(); k = await g.ev('PURE.moves(__tiles.state()).length'); need(s['lvl'] == lv and s['card'] is None and k == len(main.get('moves', [])) and await g.ev('PURE.rulesOf(__tiles.cur())') == 3, f'основная партия: {s} ходов {k}')
    p = await prog(g); raw = await g.ls('tiles-progress-v2'); o = json.loads(raw)
    need(p['v'] == 3 and o['v'] == 2 and p['next'] == lv and all(p['best'][n] == r for n, r in o['best'].items()) and p['hard'] == o['hard'] and p['marks'] == o['marks'] and p['pts'] == 120 and p['days'] == 2, 'перенос: ' + str(p)[:300])
    need(set(p['seen']['ws']) == set(await g.ev("PURE.WS_STEPS.filter(q=>q.n<%d).map(q=>q.id)" % lv)) and p['tries'] == {} and not await g.ev('PURE.wsFresh(JSON.parse(localStorage.getItem("tiles-progress"))).length'), 'показанное: ' + str(p['seen']))
    ev = [x['e'] for x in await logs(g)]; need(not [x for x in ev if x in ('reward_granted', 'ws_step', 'chapter_open', 'score')], 'перенос начислил: ' + str(ev))
    # повторный запуск ничего не меняет
    await g.reload(); need(await g.ls('tiles-progress') == json.dumps(p, ensure_ascii=False, separators=(',', ':')) or await prog(g) == p, 'повторный перенос изменил запись'); need(await g.ls('tiles-progress-v2') == raw, 'копия изменилась')
    # старая вкладка записала версию 2 с новыми полями: перенос идёт снова, без начислений
    await g.ev("(()=>{const o=JSON.parse(localStorage.getItem('tiles-progress'));o.v=2;localStorage.setItem('tiles-progress',JSON.stringify(o))})()"); await g.reload(); q = await prog(g); need(q == p, 'перенос после старой вкладки: ' + str({k: q[k] for k in q if q[k] != p.get(k)}))
    # начатая партия доигрывается по своим правилам: звёзды по доле очков, версия рекорда 3
    await whole(g); sc = [x for x in await logs(g) if x['e'] == 'score'][-1]; r = (await prog(g))['best'][str(lv)]; need(sc['rules_version'] == 3 and r['v'] == 3 and 'Для трёх звёзд' not in await g.text() and (await prog(g))['next'] == lv + 1, f'старая партия: {sc} {r}')
    await g.act('next'); await g.wait(600); need(await g.ev('__tiles.cur().rv') == 4 and (await g.st())['lvl'] == lv + 1, 'следующий расклад не по новым правилам'); await c.close()
    # повтор из записи cf0fbe8 открывается из «Пути» со своего хода
    g, c = await opened(b, e, 390, 844, ls=ls[:-1] + ",'tiles-mode':'again'}"); s = await g.st(); need(s['mode'] == 'again' and await g.ev('PURE.moves(__tiles.state()).length') == len(again.get('moves', [])) and await g.ev('PURE.rulesOf(__tiles.cur())') == 3, 'повтор: ' + str(s)); await c.close()
    # 3. возврат без партии: следующий номер, а не №1
    g, c = await opened(b, e, 390, 844, ls="{'tiles-learn':{first:1,idle:1,level:12},'tiles-progress':%s}" % (old.replace('i<%d' % lv, 'i<13'))); s = await g.st(); p = await prog(g); need(s['lvl'] == 13 and p['next'] == 13 and p['v'] == 3 and len(p['best']) == 12, f'возврат без партии: {s["lvl"]} {p["next"]}'); await c.close()
    # 4. не хватило места на копию: прежняя запись цела, игра предупреждает; место появилось — перенос доходит
    full = "{const f=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(!sessionStorage.room&&k==='tiles-progress-v2')throw new DOMException('QuotaExceededError');return f.call(this,k,v)}};"
    g, c = await opened(b, e, 390, 844, ls=ls, init=full); kept = json.loads(await g.ls('tiles-progress')); need(kept['v'] == 2 and 'next' not in kept and await g.ls('tiles-progress-v2') is None, 'без места запись изменилась: ' + str(kept)[:200])
    need('Не хватает места' in await g.text('#g-tip') and await g.ev("!!document.querySelector('.tip[data-tip=resave]')") and (await g.st())['lvl'] == lv, 'нет предупреждения: ' + await g.text('#g-tip'))
    await g.ev("sessionStorage.room='1';0"); await g.click('.tip'); await g.wait(300); p2 = await prog(g); need(p2['v'] == 3 and json.loads(await g.ls('tiles-progress-v2'))['v'] == 2 and p2['best']['1'] == kept['best']['1'] and 'Не хватает места' not in await g.text('#g-tip'), 'перенос после освобождения места: ' + str(p2)[:200]); await c.close()

async def s_q25(b, e):
    """Q-25, WS-07: первая победа на №10 даёт один шаг мастерской, один ярус и дубовый стол; повтор №10 ничего не начисляет"""
    g, c = await opened(b, e, 390, 844, q='?level=10', ls=BEST % 10); await whole(g); ev = await logs(g); ws = [x for x in ev if x['e'] == 'ws_step']; ch = [x for x in ev if x['e'] == 'chapter_open']
    need(len(ws) == 1 and ws[0]['step'] == 'stove1' and ws[0]['big'] is True and ws[0]['shown'] is True and len(ch) == 1 and ch[0]['chapter'] == 2 and ch[0]['tier'] == 1 and ch[0]['table'] == 'oak', f'финал главы: {ws} {ch}')
    G1 = "JSON.stringify((p=>({g:PURE.gifts(p),t:PURE.tableOf(p),f:PURE.wsFresh(p).map(q=>q.id),pn:PURE.chapterPanno(p,0).got,hard:Object.keys(p.hard)}))(PURE.readProgress(JSON.parse(localStorage.getItem('tiles-progress')))))"
    a = json.loads(await g.ev(G1)); need(a['g'] == {'tier': 1, 'tables': ['plank', 'oak'], 'themes': ['pech', 'gzhel']} and a['t'] == 'oak' and a['f'] == [] and a['pn'] == 10, 'подарки финала: ' + str(a))
    last = (await prog(g))['last']['main']; need(last.get('step') == 'stove1' and last.get('fin') == 0 and last.get('first') is True, 'итог победы: ' + str({k: last.get(k) for k in ('step', 'fin', 'first')}))
    await g.act('repeat'); await g.wait(700); await whole(g); ev = await logs(g); need(len([x for x in ev if x['e'] in ('ws_step', 'chapter_open')]) == 2, 'повтор начислил второй раз')
    need(json.loads(await g.ev(G1)) == a and 'step' not in (await prog(g))['last']['again'], 'повтор изменил подарки'); await c.close()

async def s_q19(b, e):
    """Q-19, §15.3: строка экспорта из настоящих записей с начатым №18 дважды импортируется в чистый профиль с тем же итогом; повреждённая и более новая строки ничего не меняют"""
    g, c = await opened(b, e, 390, 844, q='?level=18', ls=PANNO(3)[:-1] + ",'tiles-progress':{v:3,hard:{10:'2026-12-20'},best:Object.fromEntries(Array.from({length:17},(x,i)=>[i+1,{p:400+i,s:1+i%3,t:60+i,d:'2026-12-20',h:0}])),pts:0,days:0,day:null,marks:{first:'2026-12-01'},fresh:0,last:{},decor:{curtains:2}}}")
    for _ in range(2): await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]')); await g.wait(350)
    PACK = "PURE.exportPack({pr:PURE.readProgress(JSON.parse(localStorage.getItem('tiles-progress'))),main:JSON.parse(localStorage.getItem('tiles-main')),panno:JSON.parse(localStorage.getItem('tiles-panno')),set:{lang:'ru'}},'2026-12-24')"
    line = await g.ev(PACK); need(line.startswith('UZ3.') and await g.ls('tiles-uid') not in line and len(line) < 20000, 'строка: ' + line[:60]); uid = await g.ls('tiles-uid'); need(uid not in await g.ev(f"atob({json.dumps(line.split('.')[1])}.replace(/-/g,'+').replace(/_/g,'/'))"), 'в строке номер игрока'); await c.close()
    g, c = await opened(b, e, 390, 844)
    R = await g.ev("(line=>{const cur={pr:PURE.readProgress(JSON.parse(localStorage.getItem('tiles-progress')))||PURE.newProgress(),main:JSON.parse(localStorage.getItem('tiles-main')),panno:JSON.parse(localStorage.getItem('tiles-panno')),set:{}},plan=PURE.importPlan(cur,line);if(!plan.ok)return plan;const a=PURE.importApply(cur,plan.data),b2=PURE.importApply(a,PURE.exportRead(line).data),st=PURE.restoreGame(a.main);"
                   "return {ok:true,clean:plan.clean,both:plan.both,theirs:plan.theirs,same:JSON.stringify(a)===JSON.stringify(b2),lvl:a.main.lvl,moves:PURE.moves(st.state).length,next:a.pr.next,stars:PURE.starsOf(a.pr),cur:a.pr.decor.curtains,got:a.panno.got.length,seal:Object.keys(a.pr.hard),bad:PURE.importPlan(cur,line.slice(0,40)+(line[40]==='A'?'B':'A')+line.slice(41)),cut:PURE.importPlan(cur,line.slice(0,-9)),newer:PURE.importPlan(cur,'UZ4'+line.slice(3))}})(" + json.dumps(line) + ")")
    need(R['ok'] and R['clean'] and not R['both'] and R['same'] and R['lvl'] == 18 and R['moves'] == 2 and R['next'] == 18 and R['cur'] == 2 and R['got'] == 3 and R['seal'] == ['10'] and R['theirs']['wins'] == 17 and R['theirs']['main'] == 18, 'импорт: ' + str({k: R[k] for k in R if k not in ('bad', 'cut', 'newer')}))
    need(R['bad'] == {'ok': False, 'why': 'bad'} and R['cut'] == {'ok': False, 'why': 'bad'} and R['newer'] == {'ok': False, 'why': 'version'}, 'повреждённая строка: ' + str([R['bad'], R['cut'], R['newer']])); await c.close()
# ---------- ТЗ 3.2, этап 3: заказ дня ----------
BDG = "document.querySelectorAll('#g-frame circle.bdg').length"
ORDS = lambda n, pick=0: "'tiles-orders':(()=>{const d=k=>new Date(Date.now()-864e5*k).toJSON().slice(0,10),l=[%s].map(d).sort(),best={};for(const x of l)best[x]=300;return {v:1,best,n:l.length,parts:{frame:l},pick:%s,ids:{}}})()" % (','.join(str(n - i) for i in range(n)), '{frame:%d}' % pick if pick else '{}')
async def order_card(g):
    await g.act('order'); await g.until("__tiles.card()==='order'", what='карточка заказа')
async def order_go(g):
    await order_card(g); await g.act('orderGo'); await g.until("__tiles.mode()==='day'", what='партия заказа'); await g.wait(600)
async def order_win(g):
    await g.ev("__tiles.play(PURE.solve(__tiles.state(),200000).moves)"); await g.until("__tiles.card()==='done'", what='карточка победы заказа'); await g.wait(200)
async def ords(g): return json.loads(await g.ls('tiles-orders') or 'null')
async def s_order(b, e):
    """DY-02…04, RK-14: карточка заказа называет награду, партия заказа отдельна от кампании и переживает выход и перезагрузку; победа даёт один участок рамы, повтор и перезагрузка второго не дают, в звание идёт только разница"""
    g, c = await opened(b, e, q='?level=6', ls=BEST % 6); main = await g.ls('tiles-main'); d = await g.ev('__tiles.utcDay()')
    need(await g.ev(BDG) > 0, 'нет метки у «Домой» при доступном заказе (UI-16)')
    await order_card(g); t = await g.text(); need('Заказ дня' in t and '0 из 3' in t and 'участок' in t, 'карточка заказа: ' + t)
    await g.act('orderGo'); await g.until("__tiles.mode()==='day'", what='партия заказа'); await g.wait(600); s = await g.st(); need(s['n'] == 24 and s['cap'] == 2 and s['lvl'] == 6, str(s))
    need(await g.ev("document.querySelectorAll('#g-frame rect.slot').length") == 2 and not await g.ev("!!document.querySelector('#g-frame [data-act=more]')"), 'в заказе предлагается третье место полки (DY-03)')
    await g.act('rules'); await g.wait(400); t = ''
    for _ in range(6):
        t += await g.text()
        if not await g.ev("!!document.querySelector('#g-card [data-act=pgNext]:not(.off)')") or 'третьего нет' in t: break
        await g.click('#g-card [data-act="pgNext"]'); await g.wait(200)
    need('третьего нет' in t and 'Третье место полки' not in t, '«Как играть» в заказе говорит о третьем месте (UI-09): ' + t[-300:]); await g.act('close'); await g.wait(300)
    if (await g.st())['card']: await g.act('close'); await g.wait(300)
    rec = json.loads(await g.ls('tiles-day')); need(rec['date'] == d and rec.get('ov') == 1 and rec['deck'].startswith('order:') and d in rec['deck'], 'запись заказа: ' + str(rec)[:160]); need('Заказ дня' in await g.text('#g-frame'), 'шапка: ' + await g.text('#g-frame'))
    need(await g.ev(BDG) == 0, 'метка у «Домой» осталась после просмотра заказа')
    m = (await g.ev(STEP))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(500)
    await g.act('exit'); await g.wait(700); s = await g.st(); need(s['mode'] == 'main' and s['lvl'] == 6, 'не вернулись в кампанию: ' + str(s)); need(json.loads(main)['moves'] == json.loads(await g.ls('tiles-main'))['moves'], 'кампания изменилась (RK-14)')
    await order_card(g); t = await g.text(); need('Продолжить заказ' in t, 'начатый заказ не предложен: ' + t); await g.act('orderGo'); await g.wait(700); need(await g.ev('PURE.moves(__tiles.state()).length') == 1, 'заказ начат заново')
    await g.reload(); need((await g.st())['mode'] == 'day', 'перезагрузка ушла из заказа'); await order_win(g); t = await g.text(); need('Заказ выполнен' in t and '1 из 3' in t and 'Ещё два заказа' in t, 'победа: ' + t)
    need(await g.ev("!!document.querySelector('#g-card svg.ws')"), 'на карточке нет сцены с рамой'); o = await ords(g); need(o['parts'] == {'frame': [d]} and o['n'] == 1 and o['best'][d] > 0, str(o)); pts = (await prog(g))['pts']; need(pts == o['best'][d], f'очки звания {pts}, счёт даты {o["best"][d]}')
    await g.reload(); await g.until("__tiles.card()==='done'", what='карточка после перезагрузки'); o1 = await ords(g); need(o1['parts'] == o['parts'] and o1['n'] == 1 and (await prog(g))['pts'] == pts, 'перезагрузка начислила ещё')
    need(await g.ev("(()=>{const r=PURE.orderWin(__tiles.orders(),{id:__tiles.cur().id,date:__tiles.cur().date,p:9999});return r.again&&r.o===__tiles.orders()})()"), 'вторая запись той же победы не узнана')
    await g.act('orderRe'); await g.until("__tiles.mode()==='day'&&!__tiles.card()", what='повтор заказа'); await g.wait(500); await order_win(g); o2 = await ords(g); need(o2['parts'] == o['parts'] and o2['n'] == 1, 'повтор дал участок: ' + str(o2)); need((await prog(g))['pts'] == o2['best'][d] >= pts, 'повтор начислил не разницу')
    t = await g.text(); need('1 из 3' in t, t); await g.act('exit'); await g.wait(700); s = await g.st(); need(s['mode'] == 'main' and s['lvl'] == 6, str(s))
    ev = await logs(g); need(len([x for x in ev if x['e'] == 'order_win']) == 2 and len([x for x in ev if x['e'] == 'reward_granted' and x.get('kind') == 'frame_part']) == 1, 'события заказа'); await c.close()
async def s_q34(b, e):
    """Q-34, DY-01, UI-16: заказ открывается после №1 у всех (группа проверки daily ни на что не влияет); после перезапуска на следующую дату с начатым основным полем группа и позиция на месте, метка у «Домой» ведёт к заказу"""
    for arm, at in (('a', 5), ('b', 2)):   # at — сколько раскладов пройти до перезапуска
        g, c = await opened(b, e, q='?flags=daily:' + arm, ls=LEARNT)
        for n in range(1, at + 1):
            need(await g.ev(BDG) == 0 or n > 1, f'{arm}: метка на №1'); need(await g.ev("PURE.orderAccess(PURE.readProgress(JSON.parse(localStorage.getItem('tiles-progress')))||PURE.newProgress(),null)") == (n > 1), f'{arm}: доступ к заказу на №{n}')
            await g.solve(); await g.won(b=True); has = await g.ev("!!document.querySelector('#g-card [data-act=order]')"); need(has, f'{arm}: нет действия «Заказ дня» на победе №{n}')
            if n == 5: need(await g.ev("document.querySelectorAll('#g-card [data-act^=curt]').length") == 2, 'а: на победе №5 пропал выбор занавесок')
            await g.act('next'); await g.wait(700)
        if arm == 'a':
            await g.act('home'); await g.wait(450); need(await g.ev("!!document.querySelector('#scr [data-scr=order] .dot')"), 'а: после №5 в мастерской нет заказа с меткой'); await g.back()
        m = (await g.ev(STEP))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(500); main = json.loads(await g.ls('tiles-main'))['moves']; x0 = json.loads(await g.ls('tiles-experiments'))
        await g.ev("window.name=String(864e5)"); await g.p.goto(BASE + '?flags=daily:' + arm); await g.wait(500); s = await g.st(); need(await g.scr() is None and s['mode'] == 'main' and s['lvl'] == at + 1 and json.loads(await g.ls('tiles-main'))['moves'] == main, f'{arm}: позиция после перезапуска: {s}')
        need(json.loads(await g.ls('tiles-experiments')).get('a') == x0.get('a'), f'{arm}: группа изменилась'); need(await g.ev(BDG) > 0, f'{arm}: нет метки у «Домой»')
        await g.click('#g-frame [data-act="home"]'); await g.until("__tiles.scr()==='home'", what='мастерская'); need(await g.ev("!!document.querySelector('#scr [data-scr=order] .dot')"), f'{arm}: у заказа нет метки'); await g.tap('order'); await g.until("__tiles.card()==='order'", what='карточка заказа')
        await g.act('close'); await g.wait(450); need(await g.scr() == 'home', f'{arm}: карточка заказа не вернула в мастерскую'); await c.close()
    g, c = await opened(b, e, ls=LEARNT); await g.solve(); await g.won(b=True); await g.act('next'); await g.wait(700); await g.solve(); await g.won(b=True); need(await g.ev("!!document.querySelector('#g-card [data-act=order]')"), 'после №2 на победе нет кнопки заказа'); await g.act('next'); await g.wait(700)
    await g.act('home'); await g.wait(450); need(await g.ev("!!document.querySelector('#scr [data-scr=order]:not(.ord-lock)')"), 'после №2 заказ в мастерской закрыт'); await c.close()
    g, c = await opened(b, e, home=True); need(await g.scr() == 'home' and await g.ev("!!document.querySelector('#scr [data-scr=order].ord-lock')") and '№1' in await g.ev("document.querySelector('#scr [data-scr=order]').textContent"), 'новичок: заказ дня не показан на первом экране с пометкой «после №1»'); await c.close()
async def s_q35(b, e):
    """Q-35, DY-02, MP-08: общая раздача не зависит от прежнего панно, языка, темы, размера окна и поворота: совпадают имя раздачи, позиции, рисунки, серии и очки при тех же ходах"""
    out = []
    for w, h, q, ls in ((360, 640, '?level=6', BEST % 6), (844, 390, '?level=30&lang=en', (BEST % 30)[:-5] + ",'tiles-bright':'on'," + PANNO(4)[1:-1] + "}})()"), (1280, 800, '?level=12', (BEST % 12)[:-5] + "," + PANNO(7)[1:-1] + "}})()")):
        g, c = await opened(b, e, w, h, q=q, ls=ls); await order_go(g); rec = json.loads(await g.ls('tiles-day')); mv = await g.ev("PURE.solve(__tiles.state(),200000).moves")
        await g.ev("__tiles.cur().ms=60000;0"); await g.ev("__tiles.play(PURE.solve(__tiles.state(),200000).moves)"); await g.until("__tiles.card()==='done'", what='победа'); st = await g.ev("(()=>{const s=__tiles.state(),q=JSON.parse(localStorage.getItem('tiles-progress')).last.day.sc;return {ser:s.ser,most:s.most,stars:q.stars,base:q.base,series:q.series}})()")
        out.append(json.dumps([rec['deck'], rec['form'], rec['faces'], mv, st], sort_keys=True)); await c.close()
    need(out[0] == out[1] == out[2], 'раздача или счёт различаются: ' + out[0][:120] + ' | ' + out[1][:120])
async def s_q36(b, e):
    """Q-36, DY-04, DY-05: победы в три разные даты с пропусками, в одну из дат дважды — три участка; после третьего две примерки орнамента, выбор сохраняется; пропуск ничего не отнимает"""
    g, c = await opened(b, e, q='?level=6', ls=BEST % 6); dates = []
    for i, k in enumerate((0, 2, 5)):
        if k: await g.ev(f"window.name=String(864e5*{k})"); await g.reload()
        if (await g.st())['card'] == 'done': await g.act('exit'); await g.wait(700)
        await order_go(g); dates.append(await g.ev('__tiles.cur().date')); await order_win(g); o = await ords(g); need(o['parts']['frame'] == dates and o['n'] == i + 1, f'дата {k}: {o}')
        if i == 0: await g.act('orderRe'); await g.until("__tiles.mode()==='day'&&!__tiles.card()", what='повтор'); await g.wait(400); await order_win(g); need((await ords(g))['parts']['frame'] == dates, 'повтор в ту же дату дал участок')
    need(len(set(dates)) == 3, str(dates)); t = await g.text(); need('3 из 3' in t and 'Рама готова' in t, 'третья победа: ' + t); need(await g.ev("document.querySelectorAll('#g-card [data-act^=orn]').length") == 2, 'нет двух примерок')
    need('frame-1' in await g.ev("document.querySelector('#g-card svg.ws').dataset.f"), 'рама в сцене не золотая'); await g.click('#g-card [data-act="orn2"]'); await g.wait(300); need((await ords(g))['pick'] == {'frame': 2} and 'frame-3' in await g.ev("document.querySelector('#g-card svg.ws').dataset.f"), 'примерка не видна в сцене')
    await g.click('#g-card [data-act="orn1"]'); await g.wait(300); need((await ords(g))['pick'] == {'frame': 1}, 'выбор не меняется'); await g.reload(); need((await ords(g))['pick'] == {'frame': 1}, 'выбор не сохранён')
    ev = await logs(g); need(len([x for x in ev if x['e'] == 'reward_granted' and x.get('kind') == 'frame_part']) == 3, 'участков в журнале не три'); await c.close()
async def s_q37(b, e):
    """Q-37, DY-06: заказ открыт до смены даты UTC и закончен после неё — победа идёт за дату старта; сегодняшний заказ доступен отдельно и даёт свой участок; перед заменой незаконченного вчерашнего игра спрашивает"""
    g, c = await opened(b, e, q='?level=6', ls=BEST % 6); await order_go(g); d0 = await g.ev('__tiles.cur().date'); m = (await g.ev(STEP))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(500)
    await g.ev("window.name=String(864e5)"); await g.reload(); d1 = await g.ev('__tiles.utcDay()'); need(d1 != d0 and (await g.st())['mode'] == 'day' and await g.ev('__tiles.cur().date') == d0, 'вчерашний заказ потерян')
    await order_win(g); o = await ords(g); need(o['parts']['frame'] == [d0] and d1 not in o['best'], 'победа ушла не за дату старта: ' + str(o)); t = await g.text(); need('Сегодняшний заказ' in t, 'нет перехода к сегодняшнему: ' + t)
    await g.act('orderRe'); await g.until("__tiles.mode()==='day'&&!__tiles.card()", what='сегодняшний заказ'); need(await g.ev('__tiles.cur().date') == d1, 'сегодняшний заказ не начат'); await order_win(g); o = await ords(g); need(o['parts']['frame'] == [d0, d1] and o['n'] == 2, 'две даты — два участка: ' + str(o)); await c.close()
    g, c = await opened(b, e, q='?level=6', ls=BEST % 6); await order_go(g); d0 = await g.ev('__tiles.cur().date'); m = (await g.ev(STEP))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(500); await g.act('exit'); await g.wait(700)
    await g.ev("window.name=String(864e5)"); await g.reload(); await order_card(g); t = await g.text(); need('Продолжить заказ от' in t and 'Начать сегодняшний' in t, 'карточка со вчерашним заказом: ' + t)
    await g.act('orderNew'); await g.until("__tiles.card()==='orderSwap'", what='подтверждение замены'); need('не закончен' in await g.text(), await g.text()); need(json.loads(await g.ls('tiles-day'))['date'] == d0, 'заказ заменён до подтверждения')
    await g.act('orderSwapDo'); await g.until("__tiles.mode()==='day'&&!__tiles.card()", what='сегодняшний заказ'); need(json.loads(await g.ls('tiles-day'))['date'] != d0, 'сегодняшний заказ не начат'); await c.close()
async def s_q38(b, e):
    """Q-38, DY-05, DY-08: рама готова, выбор отложен — на следующий день доступны прежний выбор и новый расклад, четвёртой части не обещано; выбор меняется нажатием на раму в мастерской и в настройках"""
    g, c = await opened(b, e, q='?level=6', ls=(BEST % 6)[:-5] + "," + ORDS(3) + "}})()", home=True); await g.back()
    await g.act('home'); await g.wait(450); need(await g.ev("!!document.querySelector('#scr [data-scr=orn]')"), 'в мастерской нет выбора рамы'); need('frame-1' in await g.ev("document.querySelector('#scr svg.ws').dataset.f"), 'рама не золотая')
    await g.tap('orn'); await g.wait(300); need((await ords(g))['pick'] == {'frame': 1} and 'frame-2' in await g.ev("document.querySelector('#scr svg.ws').dataset.f"), 'нажатие на раму не меняет орнамент'); await g.tap('settings'); await g.wait(450); need('Рама: ветви' in await g.ev("document.getElementById('scr').textContent"), 'в настройках нет рамы')
    await g.tap('orn'); await g.wait(300); need((await ords(g))['pick'] == {'frame': 2}, 'настройки не меняют орнамент'); await g.p.keyboard.press('Escape'); await g.wait(450)
    await g.tap('order'); await g.until("__tiles.card()==='order'", what='карточка заказа'); t = await g.text(); need('3 из 3' in t and 'Победа даст участок' not in t and 'личный рекорд' in t, 'карточка готовой рамы: ' + t)
    await g.act('orderGo'); await g.until("__tiles.mode()==='day'", what='партия'); await g.wait(500); await order_win(g); o = await ords(g); need(len(o['parts']['frame']) == 3 and o['n'] == 4 and o['pick'] == {'frame': 2}, str(o)); t = await g.text(); need('3 из 3' in t and 'Ещё' not in t, 'победа после готовой рамы: ' + t); await c.close()
async def s_q23(b, e):
    """Q-23, PN-08: старый профиль с открытым №18 и двумя узорами прежнего панно — панно глав 10 из 10 и 7 из 15, в «Первом панно» два старых узора без пустых мест и обещаний, в заказе нет лишнего золота"""
    g, c = await opened(b, e, q='?level=18', ls=(BEST % 18)[:-5] + "," + PANNO(2)[1:-1] + "}})()"); r = await g.ev("(()=>{const pr=PURE.readProgress(JSON.parse(localStorage.getItem('tiles-progress')));return [PURE.chapterPanno(pr,0).got,PURE.chapterPanno(pr,0).of,PURE.chapterPanno(pr,1).got,PURE.chapterPanno(pr,1).of]})()"); need(r == [10, 10, 7, 15], 'панно глав: ' + str(r))
    await g.act('awards'); await g.wait(450); t = await g.ev("document.getElementById('sec-panno').textContent"); need('Первое панно' in t and await g.ev("document.querySelectorAll('#sec-panno .pan svg').length") == 2 and not await g.ev("!!document.querySelector('#sec-panno .slot')"), 'первое панно: ' + t)
    need('завтра' not in t.lower() and 'следующ' not in t.lower(), 'в архиве есть обещание: ' + t); t = await g.ev("document.getElementById('sec-orders').textContent"); need('0 из 3' in t, 'заказы: ' + t)
    need(len(json.loads(await g.ls('tiles-panno'))['got']) == 2 and not (await ords(g) or {}).get('parts'), 'прежние узоры превратились в золото'); await g.p.keyboard.press('Escape'); await g.wait(450); await g.back()
    await order_go(g); await order_win(g); need(len(json.loads(await g.ls('tiles-panno'))['got']) == 2 and (await ords(g))['parts']['frame'].__len__() == 1, 'заказ изменил первое панно'); await c.close()
async def s_ui12(b, e):
    """UI-12: плитка сводки ведёт к «Заказам дня»; перерисовка «Наград» и возврат из экрана глубже сохраняют положение списка"""
    g, c = await opened(b, e, 360, 640, q='?level=47', ls=(BEST % 47)[:-5] + "," + ORDS(3, 1) + "," + PANNO(7)[1:-1] + "}})()"); await g.act('awards'); await g.wait(450); Y = "Math.round(document.getElementById('scr').scrollTop)"
    await g.tap('go', to='sec-orders'); await g.wait(300); r = await g.ev("Math.round(document.getElementById('sec-orders').getBoundingClientRect().top)"); need(0 <= r <= 140, f'плитка «Заказы» не привела к подразделу: верх на {r}')
    await g.tap('edge'); await g.wait(300); y = await g.ev(Y); need(y > 100, f'список не прокручен: {y}'); await g.tap('edge'); await g.wait(300); need(abs(await g.ev(Y) - y) <= 2, f'перерисовка сдвинула список: было {y}, стало {await g.ev(Y)}')
    await g.p.keyboard.press('Escape'); await g.wait(450); await g.tap('settings'); await g.wait(450); await g.ev("document.getElementById('scr').scrollTop=9999;0"); y = await g.ev(Y); await g.tap('data'); await g.wait(450); need(await g.scr() == 'data', 'данные не открылись')
    await g.p.keyboard.press('Escape'); await g.wait(450); need(await g.scr() == 'settings' and abs(await g.ev(Y) - y) <= 2, f'возврат не восстановил положение списка: было {y}, стало {await g.ev(Y)}'); await c.close()
async def s_ordmove(b, e):
    """DY-07: перенос объединяет заказы по датам без суммирования; та же строка второй раз ничего не добавляет; идентификаторы побед не переносятся"""
    g, c = await opened(b, e, 390, 844, q='?level=6', ls=(BEST % 6)[:-5] + "," + ORDS(2) + "}})()"); await g.act('settings'); await g.wait(420); await g.tap('move'); await g.wait(420); line = await g.ev("document.getElementById('mv-out').value"); await c.close()
    mine = "'tiles-orders':(()=>{const d=k=>new Date(Date.now()-864e5*k).toJSON().slice(0,10);return {v:1,best:{[d(3)]:200,[d(1)]:350},n:2,parts:{frame:[d(3),d(1)]},pick:{frame:0},ids:{x:{d:d(1),n:1,w:0,f:1,it:'frame',dn:0}}}})()"
    g, c = await opened(b, e, 390, 844, q='?level=6', ls=(BEST % 6)[:-5] + "," + mine + "}})()")
    for k in range(2):
        await g.act('settings'); await g.wait(420); await g.tap('move'); await g.wait(420); await g.ev(f"document.getElementById('mv-in').value={json.dumps(line)};0"); await g.tap('check'); await g.wait(300); await g.tap('apply'); await g.wait(1200)
        o = await ords(g); d = await g.ev("[3,2,1].map(k=>new Date(Date.now()-864e5*k).toJSON().slice(0,10))"); need(o['n'] == 3 and o['parts']['frame'] == d and o['best'] == {d[0]: 200, d[1]: 300, d[2]: 350}, f'перенос {k + 1}: {o}'); need('x' in o['ids'] and len(o['ids']) == 1, 'идентификаторы побед: ' + str(o['ids']))
        await g.reload()
    await c.close()
async def s_ordold(b, e):
    """DY-07, §15.1: незаконченный расклад дня прежней сборки за заказ не выдаётся: карточка заказа предлагает его доиграть, заказ начинается с общей раздачи только после подтверждения замены"""
    g, c = await opened(b, e, q='?level=6&flags=v3:0', ls=(BEST % 6)[:-5] + "," + PANNO(2)[1:-1] + "}})()"); await g.ev("__tiles.openDay();0"); await g.until("__tiles.mode()==='day'", what='прежний расклад дня'); await g.wait(600)
    m = (await g.ev(STEP))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(1300); r = json.loads(await g.ls('tiles-day')); need(not r.get('ov') and not r['deck'].startswith('order:'), 'прежний расклад записан как заказ')
    await g.goto(BASE + '?level=6'); s = await g.st(); need(s['mode'] == 'main' and s['lvl'] == 6, 'прежний расклад дня продолжен как заказ: ' + str(s)); await order_card(g); t = await g.text(); need('Начать заказ' in t and 'Продолжить' not in t and 'dayOld' in await g.ev(ACTS) and 'orderGo' not in await g.ev(ACTS), 'карточка заказа при прежней записи: ' + t)
    await g.act('orderNew'); await g.until("__tiles.card()==='orderSwap'", what='подтверждение замены'); await g.act('orderSwapDo'); await g.until("__tiles.mode()==='day'&&!__tiles.card()", what='заказ'); await g.wait(600); r = json.loads(await g.ls('tiles-day')); need(r.get('ov') == 1 and r['deck'].startswith('order:') and (await g.st())['n'] == 24, 'заказ не начат с общей раздачи'); need(not (await ords(g) or {}).get('parts'), 'прежняя запись дала участок'); await c.close()
async def s_ordlink(b, e):
    """TM-11: ссылка на заказ несёт только дату; старая ссылка открывает сегодняшний заказ с объяснением; без доступа ссылка заказ не открывает"""
    g, c = await opened(b, e, q='?level=6&order=2026-01-05', ls=BEST % 6); await g.until("__tiles.card()==='order'", what='карточка заказа по ссылке'); t = await g.text(); need('05.01' in t and 'сегодняшний' in t, 'объяснение старой ссылки: ' + t); await c.close()
    g, c = await opened(b, e, q='?order=2026-01-05', ls=LEARNT); await g.wait(300); s = await g.st(); need(s['card'] is None and s['mode'] == 'main' and 'после расклада №1' in await g.text('#g-tip'), 'ссылка обошла порог: ' + str(s)); await c.close()
# --- проверки 4А, 4Б и 4В (ТЗ 3.2): включаются только адресом ?flags=returns:b, deals:b, klass:b ---
FACE4 = "JSON.stringify([__tiles.cur().deck,__tiles.state().tiles.map(t=>t.face),__tiles.state().cap,__tiles.rules(),__tiles.help(),!!document.querySelector('#g-frame [data-act=more]')])"
BDG4 = "[...document.querySelectorAll('#g-frame g.btn')].filter(b=>['undo','hint','shuffle'].includes(b.dataset.act)).map(b=>[b.dataset.act,(b.querySelector('.bdg-t')||{}).textContent||null,b.classList.contains('dim')])"
ACTS = "[...document.querySelectorAll('#g-card .btn')].map(b=>b.dataset.act)"
STUCK4 = STUCK.replace('s.cap===2&&PURE.slotSaves(s,3,20000)===want', 'true') + '(0)'
END4 = "(()=>{for(let seed=1;seed<80;seed++){const r=PURE.rng(seed);let s=__tiles.state();const out=[];for(let k=0;k<200&&!PURE.cleared(s);k++){if(PURE.stuck(s)||(out.length&&PURE.solve(s,4000).status==='dead'))return out;const ps=PURE.pairs(s),os=s.shelf.length<s.cap?s.tiles.map((t,i)=>i).filter(i=>PURE.open(s,i)&&!s.shelf.includes(i)):[];if(!ps.length&&!os.length)break;if(os.length&&(r()<.6||!ps.length)){const a=os[Math.floor(r()*os.length)];out.push({t:'shelf',a});s=PURE.shelve(s,a)}else{const [a,b]=ps[Math.floor(r()*ps.length)];out.push({t:'pair',a,b});s=PURE.pair(s,a,b)}}}return null})()"
KNOW = lambda n, extra='': "(o=>{Object.assign(o['tiles-learn'],{selfPick:'x',back:1});" + extra + "return o})(" + BEST % n + ")"
async def steps(g, k):
    for m in (await g.ev(STEP))[:k]: await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a']))
    await g.wait(450)
async def spend(g, k):
    """потратить k возвратов: ход и отмена, по одному"""
    for _ in range(k):
        await steps(g, 1); await g.act('undo'); await g.wait(450)
async def to_stuck(g, end=False):
    mv = await g.ev(END4 if end else STUCK4); need(mv, 'не нашли остановку'); need(await g.ev('__tiles.play(' + json.dumps(mv) + ')'), 'запись не сыграна'); await g.until("['stuck','dead','lost'].includes(__tiles.card())", 5000, 'карточка остановки'); await g.wait(450)
async def s_q06(b, e):
    """Q-06, RK-03, RK-05, RK-12, RK-17 (4А): №6 в группах А и Б — поле, полка, подсказка и перемешивание одинаковы; в Б два возврата на расклад, число у «Отмены», строка о правиле один раз; при нуле «Отмена» недоступна, остальное работает"""
    ga, ca = await opened(b, e, ls=BEST % 6, q='?level=6'); gb, cb = await opened(b, e, ls=BEST % 6, q='?level=6&flags=returns:b')
    a = json.loads(await ga.ev(FACE4)); bb = json.loads(await gb.ev(FACE4))
    need(a[:3] == bb[:3] and a[5] == bb[5], 'поле, полка или третье место в группах различаются'); need(a[0].startswith('m3:'), 'карта в 4А изменилась: ' + a[0])
    need(a[3] == 'free' and a[4] == {'r': None, 'f': None, 'h': None}, 'контроль: ' + str(a[3:5])); need(bb[3] == 'ret2' and bb[4] == {'r': 2, 'f': None, 'h': None}, 'вариант Б: ' + str(bb[3:5]))
    ta = await ga.text('#g-tip'); tb = await gb.text('#g-tip'); need('два возврата' in tb and 'Отмена тоже тратит возврат' in tb, 'в Б нет строки о правиле: ' + tb); need('возврат' not in ta, 'в контроле строка о лимите: ' + ta)
    need([x[:2] for x in await ga.ev(BDG4)] == [['undo', None], ['hint', None], ['shuffle', None]], 'в контроле числа у кнопок'); need([x[:2] for x in await gb.ev(BDG4)] == [['undo', '2'], ['hint', None], ['shuffle', None]], 'в Б числа: ' + str(await gb.ev(BDG4)))
    for g in (ga, gb): await steps(g, 4)
    for left in (1, 0):
        await gb.act('undo'); await gb.wait(450); need((await gb.ev('__tiles.help()'))['r'] == left, f'остаток после отмены не {left}')
    k = await gb.ev('PURE.moves(__tiles.state()).length'); need(k == 2, 'отмены не отмотали по одному ходу'); bd = await gb.ev(BDG4); need(bd[0] == ['undo', '0', True], 'при нуле «Отмена» не погашена: ' + str(bd))
    await gb.ev("__tiles.act('undo')"); await gb.wait(300); need(await gb.ev('PURE.moves(__tiles.state()).length') == k, 'отмена сработала при нуле')
    await gb.act('hint'); await gb.wait(300); need(((await gb.st())['tip'] or {}).get('k') in ('hint', 'shelf'), 'подсказка в Б не работает'); await gb.act('shuffle'); await gb.wait(900); need(await gb.ev('__tiles.state().shuffles') == 1, 'перемешивание в Б не работает')
    for _ in range(3): await ga.act('undo'); await ga.wait(450)
    need(await ga.ev('PURE.moves(__tiles.state()).length') == 1, 'в контроле отмена ограничена')
    ev = await logs(gb); h = [x for x in ev if x['e'] == 'help_used']; need([x['remaining'] for x in h if x['kind'] == 'undo'] == [1, 0] and [x['remaining'] for x in h if x['kind'] != 'undo'] == [None, None], 'help_used: ' + str([(x['kind'], x['remaining']) for x in h]))
    st = [x for x in ev if x['e'] == 'board_start'][-1]; need(st['rules'] == 'ret2' and st.get('lim') == {'r': 2} and len([x for x in ev if x['e'] == 'limit_told']) == 1, 'board_start: ' + str(st)[:200])
    eva = await logs(ga); need(all(x['remaining'] is None for x in eva if x['e'] == 'help_used') and [x for x in eva if x['e'] == 'board_start'][-1]['rules'] == 'free' and not [x for x in eva if x['e'] == 'limit_told'], 'контроль пишет лимит')
    # строка о правиле — один раз: на №7 её уже нет, число у «Отмены» есть
    await gb.goto(BASE + '?level=7&flags=returns:b'); need('возврат' not in await gb.text('#g-tip'), 'строка о лимите повторилась на №7'); need((await gb.ev(BDG4))[0][:2] == ['undo', '2'], 'на №7 нет числа у «Отмены»')
    # вне №6–10 лимита нет и в варианте Б
    for n in (5, 11):
        await gb.goto(BASE + f'?level={n}&flags=returns:b'); need(await gb.ev('__tiles.rules()') == 'free', f'лимит на №{n}')
    await ca.close(); await cb.close()
async def s_q11(b, e):
    """Q-11, RK-04, RK-14, RK-15 (4А): потраченный возврат переживает перезагрузку и уход в заказ дня — та же попытка, тот же остаток, те же поле и полка; заказ от лимита не зависит"""
    g, c = await opened(b, e, ls=BEST % 6, q='?level=6&flags=returns:b'); await steps(g, 4); await g.act('undo'); await g.wait(500)
    snap = "JSON.stringify([__tiles.cur().id,__tiles.state().tiles.map(t=>t.face),__tiles.state().gone,__tiles.state().shelf,PURE.moves(__tiles.state()).length,__tiles.rules(),__tiles.help().r,__tiles.learn.tries])"
    s0 = json.loads(await g.ev(snap)); need(s0[5] == 'ret2' and s0[6] == 1 and s0[4] == 3, str(s0[4:]))
    await g.goto(BASE); need(json.loads(await g.ev(snap)) == s0, 'перезагрузка без адресной метки изменила попытку: ' + str(json.loads(await g.ev(snap))[4:])); need((await g.ev(BDG4))[0][:2] == ['undo', '1'], 'число у «Отмены» после перезагрузки')
    await order_go(g); need(await g.ev('__tiles.rules()') == 'free' and await g.ev('__tiles.help()') == {'r': None, 'f': None, 'h': None}, 'заказ ограничен лимитом кампании'); need(not any(x[1] for x in await g.ev(BDG4)), 'в заказе числа у кнопок помощи')
    await steps(g, 2); await g.act('undo'); await g.wait(450); await g.act('undo'); await g.wait(450); await g.act('undo'); await g.wait(450)
    await g.act('exit'); await g.wait(700); need(json.loads(await g.ev(snap)) == s0, 'после заказа попытка другая: ' + str(json.loads(await g.ev(snap))[4:]))
    # смена ориентации новую попытку не начинает
    await g.p.set_viewport_size({'width': 812, 'height': 375}); await g.wait(500); need(json.loads(await g.ev(snap)) == s0, 'поворот изменил попытку'); await c.close()
async def s_q39(b, e):
    """Q-39, RK-05 (4А): в варианте Б два возврата потрачены, тупик — в карточке нет отмены, сказано, что возвраты кончились, есть перемешивание; после него игра идёт дальше без поражения и без предложений"""
    g, c = await opened(b, e, ls=BEST % 8, q='?level=8&flags=returns:b'); await steps(g, 3); await to_stuck(g)
    need(await g.ev('__tiles.card()') == 'stuck', 'ждали «Ходов нет»'); acts = await g.ev(ACTS); t = await g.text(); need('undo' in acts and 'Останется: 1' in t, 'с двумя возвратами карточка не показывает цену возврата: ' + str(acts) + ' ' + t)
    await g.act('undo'); await g.wait(500); need((await g.ev('__tiles.help()'))['r'] == 1, 'возврат из карточки не списан'); await spend(g, 1); need((await g.ev('__tiles.help()'))['r'] == 0, 'второй возврат не списан')
    await to_stuck(g); need(await g.ev('__tiles.card()') == 'stuck', 'при нуле возвратов не «Ходов нет», а ' + str(await g.ev('__tiles.card()')))
    acts = await g.ev(ACTS); t = await g.text(); need('undo' not in acts and 'shuffleDo' in acts and 'закончились' in t, 'карточка при нуле: ' + str(acts) + ' ' + t); need('lostAgain' not in acts and 'easyGo' not in acts, 'в 4А предложено поражение или лёгкая попытка')
    await g.act('shuffleDo'); await g.wait(900); s = await g.st(); need(s['card'] is None and await g.ev('__tiles.state().shuffles') == 1 and await g.ev("PURE.solve(__tiles.state(),40000).status") == 'solved', 'после перемешивания игра не идёт: ' + str(s))
    ev = await logs(g); need(not [x for x in ev if x['e'] in ('board_lose', 'easy_offer')], 'в 4А записано поражение'); de = [x for x in ev if x['e'] == 'dead_end']; need(de[-1]['exit'] is True and de[-1]['returns_left'] == 0, 'dead_end: ' + str(de[-1])); await c.close()
async def s_q05b(b, e):
    """Q-05, MP-04, MP-07 (4Б): в варианте Б №6–10 раздаются по карте 4, остальные — по карте 3; начатая партия карты 4 доигрывается и без адресной метки; в контроле раздача прежняя"""
    g, c = await opened(b, e, ls=BEST % 10, q='?level=6&flags=deals:b'); a = json.loads(await g.ev(FACE4)); need(a[0].startswith('m4:') and a[3] == 'free' and a[2] == 2, 'вариант Б на №6: ' + str(a[0]) + ' ' + str(a[2:5]))
    g0, c0 = await opened(b, e, ls=BEST % 10, q='?level=6'); z = json.loads(await g0.ev(FACE4)); need(z[0].startswith('m3:') and z[1] != a[1] and len(z[1]) == len(a[1]) == 68, 'контроль на №6: ' + z[0]); await c0.close()
    await steps(g, 3); await g.goto(BASE); s = json.loads(await g.ev(FACE4)); need(s[0] == a[0] and s[1] == a[1] and await g.ev('PURE.moves(__tiles.state()).length') == 3, 'партия карты 4 после перезагрузки: ' + s[0])
    ev = await logs(g); need([x for x in ev if x['e'] == 'board_resume'][-1]['map'] == 4, 'в событии карта не 4')
    await g.solve(); await g.won(b=True); w = [x for x in await logs(g) if x['e'] == 'board_win'][-1]; need(w.get('level', w.get('n')) == 6 and w['map'] == 4 and w['help_mode'] == 'free' and (await prog(g))['best']['6']['s'] >= 1, 'победа на карте 4: ' + str(w)[:200])
    for n, want in ((7, 'm4:'), (10, 'm4:'), (5, 'm3:'), (11, 'm3:'), (30, 'm3:')):
        await g.goto(BASE + f'?level={n}&flags=deals:b'); d = await g.ev('__tiles.cur().deck'); need(d.startswith(want), f'№{n}: раздача {d}')
    await c.close()
async def s_q07(b, e):
    """Q-07, Q-08, RK-03, RK-08, RK-10 (4В): на среднем №6 — запас 2/1/2 и два места без третьего; два возврата потрачены, тупик — предложено перемешивание, после него игра идёт; запас исчерпан и ходов нет — «Расклад не сложился» с причиной, «Заново» одним нажатием даёт ту же раздачу и полный запас"""
    g, c = await opened(b, e, ls=BEST % 6, q='?level=6&flags=klass:b'); a = json.loads(await g.ev(FACE4))
    need(a[3] == 'class' and a[4] == {'r': 2, 'f': 1, 'h': 2} and a[2] == 2 and a[5] is False, 'правила класса на №6: ' + str(a[2:])); need(await g.ev("document.querySelectorAll('#g-frame rect.slot').length") == 2, 'мест на полке не два')
    need([x[1] for x in await g.ev(BDG4)] == ['2', '2', '1'], 'числа у кнопок: ' + str(await g.ev(BDG4))); t = await g.text('#g-tip'); need('возвратов 2' in t and 'подсказок 2' in t, 'нет строки о запасе: ' + t)
    await spend(g, 2); await to_stuck(g); need(await g.ev('__tiles.card()') == 'stuck', 'при перемешивании в запасе записано ' + str(await g.ev('__tiles.card()')))
    acts = await g.ev(ACTS); need('shuffleDo' in acts and 'undo' not in acts and 'moreDo' not in acts, 'карточка тупика: ' + str(acts))
    await g.act('shuffleDo'); await g.wait(900); s = await g.st(); need(s['card'] is None and (await g.ev('__tiles.help()')) == {'r': 0, 'f': 0, 'h': 2}, 'после перемешивания: ' + str(s['card']) + ' ' + str(await g.ev('__tiles.help()')))
    need([x[1:] for x in await g.ev(BDG4)] == [['0', True], ['2', False], ['0', True]], 'кнопки при нуле: ' + str(await g.ev(BDG4)))
    await c.close()
    # запас исчерпан в начале партии: два возврата и перемешивание с кнопки, затем положение без выхода
    g, c = await opened(b, e, ls=BEST % 6, q='?level=6&flags=klass:b'); await spend(g, 2); await g.act('shuffle'); await g.wait(900); need(await g.ev('__tiles.help()') == {'r': 0, 'f': 0, 'h': 2}, 'запас после двух возвратов и перемешивания: ' + str(await g.ev('__tiles.help()')))
    faces = await g.ev("JSON.stringify(__tiles.sameFaces())"); t0 = await g.ev('__tiles.learn.tries'); await to_stuck(g, True)
    need(await g.ev('__tiles.card()') == 'lost', 'запас исчерпан, ходов нет, а карточка ' + str(await g.ev('__tiles.card()'))); t = await g.text(); need('Расклад не сложился' in t and ('запас помощи' in t or 'не осталось' in t), 'карточка проигрыша: ' + t)
    need(await g.ev(ACTS) == ['lostAgain', 'home'], 'действия проигрыша: ' + str(await g.ev(ACTS)))
    await g.reload(); await g.until("__tiles.card()==='lost'", what='проигрыш после перезагрузки'); need(await g.ev('__tiles.learn.lost') == '6:1', 'перезагрузка посчитала проигрыш второй раз: ' + str(await g.ev('__tiles.learn.lost')))
    await g.act('lostAgain'); await g.wait(700); s = await g.st(); need(s['card'] is None and await g.ev('PURE.moves(__tiles.state()).length') == 0 and await g.ev("JSON.stringify(__tiles.sameFaces())") == faces, '«Заново» дало другую раздачу или не с начала')
    need(await g.ev('__tiles.help()') == {'r': 2, 'f': 1, 'h': 2} and await g.ev('__tiles.learn.tries') != t0, 'новая попытка без полного запаса')
    ev = await logs(g); lo = [x for x in ev if x['e'] == 'board_lose']; need(len(lo) == 1 and lo[0]['streak'] == 1 and lo[0]['why'] in ('stuck', 'dead') and lo[0]['rules'] == 'class' and not [x for x in ev if x['e'] == 'easy_offer'], 'board_lose: ' + str(lo))
    # в контроле на том же №6 третье место есть и поражения нет
    g0, c0 = await opened(b, e, ls=BEST % 6, q='?level=6'); z = json.loads(await g0.ev(FACE4)); need(z[0] == a[0] and z[1] == a[1] and z[5] is True, 'в 4В карта отличается от контроля'); await c0.close(); await c.close()
async def s_q09(b, e):
    """Q-09, RK-11 (4В): два проигрыша подряд на №10 — предложены обычный повтор и лёгкая попытка; лёгкая победа даёт одну звезду, следующий номер и шаг мастерской, но не рекорд, не очки звания и не печать"""
    g, c = await opened(b, e, ls=KNOW(10, "o['tiles-progress'].hard={};"), q='?level=10&flags=klass:b'); need(await g.ev('__tiles.help()') == {'r': 1, 'f': 0, 'h': 1} and (await g.st())['cap'] == 2, '№10: ' + str(await g.ev('__tiles.help()')))
    for k in (1, 2):
        await spend(g, 1); await to_stuck(g); need(await g.ev('__tiles.card()') == 'lost', f'проигрыш {k}: карточка ' + str(await g.ev('__tiles.card()')))
        acts = await g.ev(ACTS); need(acts == (['lostAgain', 'home'] if k == 1 else ['lostAgain', 'easyGo', 'home']), f'проигрыш {k}: действия {acts}')
        if k == 1: await g.act('lostAgain'); await g.wait(700)
    t = await g.text(); need('Лёгкая попытка' in t and 'Обычный повтор' in t and 'одну звезду' in t, 'карточка выбора: ' + t)
    await g.act('easyGo'); await g.wait(700); s = await g.st(); need(s['card'] is None and s['cap'] == 3 and await g.ev('__tiles.rules()') == 'easy' and await g.ev('__tiles.cur().easy') == 1 and await g.ev('__tiles.help()') == {'r': None, 'f': None, 'h': None}, 'лёгкая попытка: ' + str(s))
    need('Лёгкая попытка' in await g.text('#g-tip'), 'нет строки о лёгкой попытке'); need(not any(x[1] for x in await g.ev(BDG4)), 'в лёгкой попытке числа у кнопок')
    await g.reload(); need(await g.ev('__tiles.cur().easy') == 1 and (await g.st())['cap'] == 3, 'перезагрузка сняла лёгкую попытку')
    p0 = await prog(g); await g.ev("__tiles.play(PURE.solve(__tiles.state(),200000).moves)"); await g.won(b=True); p = await prog(g)
    need(p['best']['10']['s'] == 1 and p['best']['10']['p'] == 0 and p['next'] == 11 and '10' not in p['hard'] and p['pts'] == p0['pts'], 'итог лёгкой победы: ' + str(p['best']['10']) + ' ' + str(p['hard']))
    need(await g.ev('__tiles.learn.lost') == '', 'серия проигрышей не сброшена')
    ev = await logs(g); w = [x for x in ev if x['e'] == 'board_win'][-1]; need(w['help_mode'] == 'easy' and w['stars'] == 1, 'board_win: ' + str(w)[:200])
    need(len([x for x in ev if x['e'] == 'easy_offer']) == 1 and len([x for x in ev if x['e'] == 'easy_start']) == 1 and len([x for x in ev if x['e'] == 'board_lose']) == 2, 'события лёгкой попытки')
    need([x for x in ev if x['e'] == 'ws_step'] and not [x for x in ev if x['e'] == 'reward_granted' and x.get('kind') == 'master'], 'шаг мастерской не выдан или выдана печать'); await c.close()
async def s_q40(b, e):
    """Q-40, RK-07 (4В): перемешивание в запасе не получилось технически — ничего не списано, поражения нет, положение то же, выход есть; совет о полке сам ход не называет"""
    g, c = await opened(b, e, ls=KNOW(6), q='?level=6&flags=klass:b'); await spend(g, 2); await to_stuck(g); need(await g.ev('__tiles.card()') == 'stuck', str(await g.ev('__tiles.card()')))
    snap = "JSON.stringify([__tiles.state().gone,__tiles.state().shelf,__tiles.state().shuffles,__tiles.help()])"; s0 = await g.ev(snap)
    for bad in ("PURE.reshuffle=()=>null;0", "PURE.reshuffle=()=>{throw new Error('сбой')};0"):
        await g.ev(bad); await g.act('shuffleDo') if 'shuffleDo' in await g.ev(ACTS) else await g.ev("__tiles.act('shuffleDo')"); await g.wait(600)
        need(await g.ev('__tiles.card()') == 'stuck' and await g.ev(snap) == s0, 'сбой перемешивания изменил партию или дал поражение: ' + str(await g.ev('__tiles.card()')))
    acts = await g.ev(ACTS); need('restart' in acts and 'lostAgain' not in acts, 'после сбоя нет выхода: ' + str(acts)); ev = await logs(g); need(not [x for x in ev if x['e'] == 'board_lose'] and not [x for x in ev if x['e'] == 'help_used' and x['kind'] == 'shuffle'], 'сбой записан расходом или поражением'); await c.close()
    # RK-07: пар нет, место на полке есть. В контроле игра через паузу называет плитку, по правилам класса — нет; кнопка «Подсказка» называет
    NOPAIR = "(()=>{for(let seed=1;seed<80;seed++){const r=PURE.rng(seed);let s=__tiles.state();const out=[];while(PURE.pairs(s).length){const ps=PURE.pairs(s),[a,b]=ps[Math.floor(r()*ps.length)];out.push({t:'pair',a,b});s=PURE.pair(s,a,b)}if(!PURE.cleared(s)&&PURE.solve(s,20000).status==='solved')return out}return null})()"
    res = {}
    for arm in ('a', 'b'):
        g, c = await opened(b, e, ls=KNOW(8), q='?level=8&flags=klass:' + arm); mv = await g.ev(NOPAIR); need(mv, 'нет положения без пар'); await g.ev('__tiles.play(' + json.dumps(mv) + ')'); await g.wait(11000)
        res[arm] = (await g.st())['tip'] or {}
        if arm == 'b':
            need(not res['b'].get('ids'), 'по правилам класса игра сама назвала плитку: ' + str(res['b'])); await g.act('hint'); await g.wait(400); need(((await g.st())['tip'] or {}).get('ids'), 'кнопка «Подсказка» плитку не назвала'); need((await g.ev('__tiles.help()'))['h'] == 1, 'подсказка не списана')
        await c.close()
    need(res['a'].get('ids') or res['a'].get('k') is None, 'контроль: ' + str(res['a']))
async def s_q41(b, e):
    """Q-41, RK-04, RK-05 (4В): расклад из двух полей — один возврат из тупика отматывает несколько ходов и стоит один возврат; на втором поле остаток общий, журнал полный"""
    g, c = await opened(b, e, ls=BEST % 12, q='?level=12'); need(await g.ev("!!__tiles.cur().multi"), '№12 не из двух полей')
    await g.ev("__tiles.rule({id:'class',cap:2,lim:{r:2,f:1,h:2}});0"); await g.wait(300); need(await g.ev('__tiles.help()') == {'r': 2, 'f': 1, 'h': 2} and [x[1] for x in await g.ev(BDG4)] == ['2', '2', '1'], 'правила на тестовом раскладе не встали')
    DEAD = "(()=>{for(let seed=1;seed<80;seed++){const r=PURE.rng(seed);let s=__tiles.state();const out=[];for(let k=0;k<200&&!PURE.cleared(s)&&!PURE.stuck(s);k++){const ps=PURE.pairs(s),os=s.shelf.length<s.cap?s.tiles.map((t,i)=>i).filter(i=>PURE.open(s,i)&&!s.shelf.includes(i)):[];if(!ps.length&&!os.length)break;if(os.length&&(r()<.5||!ps.length)){const a=os[Math.floor(r()*os.length)];out.push({t:'shelf',a});s=PURE.shelve(s,a)}else{const [a,b]=ps[Math.floor(r()*ps.length)];out.push({t:'pair',a,b});s=PURE.pair(s,a,b)}if(PURE.solve(s,3000).status==='dead'&&PURE.solve(s.prev,3000).status==='dead'&&!PURE.stuck(s))return out}}return null})()"
    mv = await g.ev(DEAD); need(mv, 'не нашли доказанный тупик'); await g.ev('__tiles.play(' + json.dumps(mv) + ')'); await g.until("__tiles.card()==='dead'", 6000, 'карточка тупика'); await g.wait(450)
    n = await g.ev('PURE.retreat(__tiles.state())'); need(n >= 2, f'возврат всего на {n} ход'); t = await g.text(); need('Останется: 1' in t, 'цена возврата не показана: ' + t); k0 = await g.ev('PURE.moves(__tiles.state()).length')
    await g.act('back'); await g.wait(600); need(await g.ev('PURE.moves(__tiles.state()).length') == k0 - n and await g.ev('__tiles.help()') == {'r': 1, 'f': 1, 'h': 2}, 'возврат списан не один раз: ' + str(await g.ev('__tiles.help()')))
    await g.solve(); await g.until(f"{PART}===1&&!document.querySelector('.pass')", what='второе поле'); await g.wait(500)
    need(await g.ev('__tiles.help()') == {'r': 1, 'f': 1, 'h': 2} and (await g.ev(BDG4))[0][:2] == ['undo', '1'], 'на втором поле остаток не общий: ' + str(await g.ev('__tiles.help()')))
    await steps(g, 1); await g.act('undo'); await g.wait(450); need((await g.ev('__tiles.help()'))['r'] == 0, 'отмена на втором поле не списана'); await g.act('restart') if False else None
    ev = await logs(g); h = [x for x in ev if x['e'] == 'help_used']; need([(x['kind'], x['remaining'], x['steps_rewound']) for x in h] == [('return', 1, n), ('undo', 0, 1)], 'журнал помощи: ' + str([(x['kind'], x['remaining'], x['steps_rewound']) for x in h])); await c.close()
async def s_screens4(b, e):
    """UI-15, RK-05, RK-10, RK-11: экраны проверок 4А и 4В в пяти окнах на двух языках — поле с числами у кнопок помощи, тупик с ценой возврата, тупик без возвратов, «Расклад не сложился», выбор лёгкой попытки, поле лёгкой попытки: ничего не обрезано и не налезает, кнопки не меньше 44, главное действие на месте"""
    EDGE = "(()=>{const o=[];for(const e of document.querySelectorAll('.tile .t-face,.tile rect.t-side,#g-frame rect.slot,#g-frame .btn,#g-frame .bdg')){const r=e.getBoundingClientRect();if(r.left<-.5||r.top<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5)o.push(e.getAttribute('class'))}return o})()"
    async def one(w, h, lang):
        bad = []
        async def look(g, k, main=None):
            r = await g.p.evaluate(OVER) + await g.p.evaluate(FIT, main); bad.extend(f'{w}×{h} {lang} {k}: {x}' for x in r[:3])
        # 4А: два возврата на №8 — число у «Отмены», тупик с ценой возврата, тупик без возвратов
        g, c = await opened(b, e, w, h, q=f'?level=8&lang={lang}&flags=returns:b', ls=BEST % 8); await g.wait(400); need((await g.ev(BDG4))[0][1] == '2', f'{w}×{h} {lang}: нет числа у «Отмены»'); await look(g, 'поле с двумя возвратами')
        f = await g.ev(EDGE); need(not f, f'{w}×{h} {lang}: поле, полка или число у кнопки за краем: {f[:3]}')
        await steps(g, 3); await to_stuck(g); await look(g, 'тупик с ценой возврата', '#g-card [data-act="undo"]'); await g.act('undo'); await g.wait(500); await spend(g, 1)
        await to_stuck(g); need('undo' not in await g.ev(ACTS), f'{w}×{h} {lang}: при нуле возвратов в карточке есть отмена'); await look(g, 'тупик без возвратов', '#g-card [data-act="shuffleDo"]'); await c.close()
        # 4В: правила класса на №10 — три числа у кнопок, проигрыш, второй проигрыш с выбором, лёгкая попытка
        g, c = await opened(b, e, w, h, q=f'?level=10&lang={lang}&flags=klass:b', ls=KNOW(10)); await g.wait(400); need([x[1] for x in await g.ev(BDG4)] == ['1', '1', '0'], f'{w}×{h} {lang}: числа у кнопок: ' + str(await g.ev(BDG4))); await look(g, 'поле с запасом по классу')
        f = await g.ev(EDGE); need(not f, f'{w}×{h} {lang}: поле с запасом за краем: {f[:3]}')
        await spend(g, 1); await to_stuck(g); need(await g.ev('__tiles.card()') == 'lost', f'{w}×{h} {lang}: нет карточки проигрыша'); await look(g, 'проигрыш', '#g-card [data-act="lostAgain"]')
        await g.act('lostAgain'); await g.wait(700); await spend(g, 1); await to_stuck(g); need(await g.ev(ACTS) == ['lostAgain', 'easyGo', 'home'], f'{w}×{h} {lang}: нет выбора лёгкой попытки'); await look(g, 'проигрыш с выбором', '#g-card [data-act="lostAgain"]')
        await g.act('easyGo'); await g.wait(800); need((await g.st())['cap'] == 3, f'{w}×{h} {lang}: в лёгкой попытке не три места'); await look(g, 'лёгкая попытка'); f = await g.ev(EDGE); need(not f, f'{w}×{h} {lang}: поле лёгкой попытки за краем: {f[:3]}'); await c.close()
        return bad
    bad = []
    for l in ('ru', 'en'): bad += sum(await asyncio.gather(*[one(w, h, l) for w, h in FIVE]), [])
    need(not bad, '; '.join(bad[:8]))
# --- замечания независимой проверки этапа 3 ---
NOORD = "{const f=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(sessionStorage.block&&k==='tiles-orders')throw new DOMException('Quota','QuotaExceededError');return f.call(this,k,v)}}"
async def s_orderdebt(b, e):
    """DY-04, DY-07 (проверка этапа 3, п. 1): запись заказов не удалась на последнем ходе — участок рамы не пропадает: после перезагрузки победа дописана один раз, «Попробовать ещё раз» дописывает сразу"""
    g, c = await opened(b, e, q='?level=6', ls=BEST % 6, init=NOORD); d = await g.ev('__tiles.utcDay()'); await order_go(g); await g.ev("sessionStorage.block=1;0"); await order_win(g)
    need(await ords(g) is None and '1 из 3' in await g.text(), 'сбой записи не воспроизведён: ' + str(await ords(g))); pts = (await prog(g))['pts']; need(pts > 0, 'победа не записана в прогресс')
    await g.reload(); need(await ords(g) is None and await g.ev("JSON.stringify(__tiles.orders().parts)") == json.dumps({'frame': [d]}, separators=(',', ':')), 'при закрытом хранилище участок не показан: ' + str(await g.ev("JSON.stringify(__tiles.orders().parts)")))
    await g.ev("sessionStorage.removeItem('block');0"); await g.reload(); o = await ords(g); need(o and o['parts'] == {'frame': [d]} and o['n'] == 1 and o['best'][d] == pts, 'победа не дописана после перезагрузки: ' + str(o))
    await g.reload(); o1 = await ords(g); need(o1['parts'] == o['parts'] and o1['n'] == 1 and (await prog(g))['pts'] == pts, 'долг выдан дважды: ' + str(o1))
    await g.act('home') if await g.ev("__tiles.card()==='done'") else None; await c.close()
    # «Попробовать ещё раз» дописывает заказ, не дожидаясь перезагрузки
    g, c = await opened(b, e, q='?level=6', ls=BEST % 6, init=NOORD); await order_go(g); await g.ev("sessionStorage.block=1;0"); await order_win(g); need(await ords(g) is None, 'сбой записи не воспроизведён')
    await g.ev("__tiles.act('resave')"); await g.wait(200); need(await ords(g) is None, 'запись прошла при закрытом хранилище'); await g.ev("sessionStorage.removeItem('block');0"); await g.ev("__tiles.act('resave')"); await g.wait(200)
    o = await ords(g); need(o and o['parts'] == {'frame': [d]} and o['n'] == 1, '«Сохранить ещё раз» заказ не дописало: ' + str(o)); need('owe' not in await prog(g), 'долг не погашен после записи'); await c.close()
async def s_debt2(b, e):
    """Итоговая приёмка, п. 3 и 4: запись заказов не удаётся два дня подряд с закрытием страницы — после починки дописаны обе победы, по участку рамы на дату и по одному разу; кнопка повтора записи на карточке победы называется «Сохранить ещё раз» / «Save again»"""
    g, c = await opened(b, e, q='?level=6', ls=BEST % 6, init=NOORD); d1 = await g.ev('__tiles.utcDay()'); await order_go(g); await g.ev("sessionStorage.block=1;0"); await order_win(g)
    t = await g.text(); need('Сохранить ещё раз' in t and 'Попробовать ещё раз' not in t and 'Повторить заказ' in t, 'подпись повтора записи: ' + t); p1 = (await prog(g))['pts']
    need([x['d'] for x in (await prog(g)).get('owe', [])] == [d1], 'долг первой даты не записан: ' + str((await prog(g)).get('owe')))
    await next_day(g); d2 = await g.ev('__tiles.utcDay()'); need(d2 > d1, 'дата не сменилась'); await order_go(g); await order_win(g); need(await ords(g) is None, 'сбой записи второго дня не воспроизведён')
    need([x['d'] for x in (await prog(g)).get('owe', [])] == [d1, d2], 'долг двух дат не записан: ' + str((await prog(g)).get('owe'))); p2 = (await prog(g))['pts']; need(p2 > p1, 'очки второго заказа не начислены')
    await g.ev("sessionStorage.removeItem('block');0"); await g.reload(); o = await ords(g); need(o and o['parts'] == {'frame': [d1, d2]} and o['n'] == 2 and set(o['best']) == {d1, d2}, 'дописаны не обе победы: ' + str(o)); need('owe' not in await prog(g), 'долг остался в прогрессе после дописывания: ' + str((await prog(g)).get('owe')))
    await g.reload(); o1 = await ords(g); need(o1['parts'] == o['parts'] and o1['n'] == 2 and o1['best'] == o['best'] and (await prog(g))['pts'] == p2, 'долг выдан дважды: ' + str(o1)); await c.close()
    g, c = await opened(b, e, q='?level=6&lang=en', ls=BEST % 6, init=NOORD); await order_go(g); await g.ev("sessionStorage.block=1;0"); await order_win(g); t = await g.text(); need('Save again' in t and 'Try again' not in t, 'EN: подпись повтора записи: ' + t); await c.close()
HOTS = """(()=>{const box=e=>{const r=e.getBoundingClientRect();return {a:e.dataset.scr,to:e.dataset.to||e.dataset.v||'',label:e.getAttribute('aria-label')||'',tab:e.tabIndex,l:r.left,t:r.top,r:r.right,b:r.bottom}},hit=[];
  const hot=[...document.querySelectorAll('#scr .ws-hot')].map(box),nav=[...document.querySelectorAll('#scr .ws-nav')].map(box),l=[...hot,...nav],pb=box(document.querySelector('#scr .home-play'));
  for(const a of nav)if(Math.min(a.r,pb.r)-Math.max(a.l,pb.l)>1&&Math.min(a.b,pb.b)-Math.max(a.t,pb.t)>1)hit.push(a.label+' × «Играть»');
  for(let i=0;i<l.length;i++)for(let j=i+1;j<l.length;j++){const a=l[i],b=l[j];if(Math.min(a.r,b.r)-Math.max(a.l,b.l)>1&&Math.min(a.b,b.b)-Math.max(a.t,b.t)>1)hit.push(a.label+' × '+b.label)}
  const art=document.querySelector('#scr .home-art').getBoundingClientRect();return {l:hot,nav,hit,out:l.filter(q=>q.l<art.left-1||q.t<art.top-1||q.r>art.right+1||q.b>art.bottom+1).map(q=>q.label),small:l.filter(q=>q.r-q.l<43.5||q.b-q.t<43.5).map(q=>q.label)}})()"""
async def s_stage6(b, e):
    """TM-07, WS-04, WS-09, WS-10: имя из двух слов и числа меняется перебором без поля ввода и сохраняется; стол примеряется, «Отмена» и «Назад» оставляют прежний, «Применить» переживает перезапуск; предметы сцены дублируют кнопки, подписаны, не пересекаются и не притворяются кнопками, пока перехода нет; украшения за звёзды выдаются один раз"""
    g, c = await opened(b, e, q='?lang=ru', ls=BEST % 12, home=True); need(await g.scr() == 'home', 'нет мастерской')
    # WS-09: 23 звезды до этой сборки — порог 20 выдан при запуске один раз
    need((await prog(g)).get('items') == ['star20'], 'украшение за 20 звёзд не выдано: ' + str((await prog(g)).get('items'))); ev = await logs(g); need(not [x for x in ev if x['e'] == 'reward_granted'], 'догоняющая выдача записала событие награды')
    # WS-04: стол, полка, печь, панно; зоны с подписями, с клавиатуры доступны, не пересекаются
    for w, h in FIVE:
        await g.p.set_viewport_size({'width': w, 'height': h}); await g.settled([w, h]); r = await g.ev(HOTS); acts = sorted((q['a'], q['to']) for q in r['l'])
        need(acts == [('awards', 'sec-seals'), ('awards', 'top'), ('curt', ''), ('play', ''), ('theme', '')], f'{w}×{h}: предметы сцены {acts}'); need(all(q['label'] and q['tab'] >= 0 for q in r['l']), f'{w}×{h}: предмет без подписи или вне обхода: {r["l"]}')
        need(not r['hit'] and not r['out'] and not r['small'], f'{w}×{h}: зоны пересекаются {r["hit"]}, за сценой {r["out"]}, мельче 44 {r["small"]}')
        need([(q['to'], q['label']) for q in r['nav']] == [('1', 'К стене «У двери»'), ('2', 'К стене «Горница»')] and r['nav'][0]['l'] < r['nav'][1]['l'], f'{w}×{h}: стрелки стен {r["nav"]}')
    await g.p.set_viewport_size({'width': 375, 'height': 812}); await g.settled([375, 812])
    th = await g.ev('document.documentElement.dataset.theme'); await g.click('#scr .ws-hot[data-scr="theme"]'); await g.wait(300); need(await g.scr() == 'home' and await g.ev('document.documentElement.dataset.theme') != th, 'печь не сменила тему'); need((await prog(g))['theme'] != 'auto', 'тема не записана')
    await g.click('#scr .ws-hot[data-scr="theme"]'); await g.click('#scr .ws-hot[data-scr="theme"]'); await g.wait(300); need((await prog(g))['theme'] == 'auto', 'перебор тем не вернулся к «как в главе»: ' + (await prog(g))['theme'])
    await g.wait(400); await g.click('#scr .ws-hot[data-to="sec-seals"]'); await g.wait(450); need(await g.scr() == 'awards', 'полка не открыла награды'); await g.p.keyboard.press('Escape'); await g.wait(450); need(await g.scr() == 'home', 'награды не вернули в мастерскую')
    await g.click('#scr .ws-hot[data-to="top"]'); await g.wait(450); need(await g.scr() == 'awards', 'панно не открыло коллекцию'); await g.p.keyboard.press('Escape'); await g.wait(450)
    # TM-07: имя
    await g.tap('settings'); await g.wait(420); t0 = await g.tx('#scr [data-scr="name"]'); need(re.match(r'^Имя: \S+ \S+ \d{1,2}$', t0), 'кнопка имени: ' + t0); need('name' not in await prog(g), 'имя записано до выбора')
    await g.tap('name'); await g.wait(420); need(await g.scr() == 'name' and await g.ev("document.querySelectorAll('#scr input,#scr textarea,#scr [contenteditable]').length") == 0, 'на экране имени есть поле ввода')
    n0 = (await g.tx('#scr .nm-now')).split(' ')
    for k, i in (('na', 0), ('nn', 1), ('nk', 2)):
        await g.tap(k); await g.wait(150); n1 = (await g.tx('#scr .nm-now')).split(' '); need(n1[i] != n0[i] and [x for j, x in enumerate(n1) if j != i] == [x for j, x in enumerate(n0) if j != i], f'{k}: {n0} → {n1}'); n0 = n1
    v = (await prog(g)).get('name'); need(isinstance(v, list) and len(v) == 3 and await g.ev(f"PURE.nameText({json.dumps(v)})") == ' '.join(n0), 'имя не записано: ' + str(v))
    await g.p.keyboard.press('Escape'); await g.wait(420); need(await g.scr() == 'settings' and ' '.join(n0) in await g.tx('#scr [data-scr="name"]'), 'настройки не показывают новое имя')
    need(' '.join(n0) not in json.dumps(await logs(g), ensure_ascii=False) and str(v) not in str([x for x in await logs(g) if x['e'] == 'name_changed']), 'имя попало в журнал событий')
    # WS-10: стол
    need('Стол: Дубовый' in await g.tx('#scr [data-scr="table"]'), 'кнопка стола: ' + await g.tx('#scr')); await g.tap('table'); await g.wait(420); need(await g.scr() == 'table', 'экран стола')
    TB = "({img:[...document.querySelectorAll('#scr .tb-art image')].map(e=>e.getAttribute('href')).filter(h=>/table-/.test(h)).join(),on:[...document.querySelectorAll('#scr [data-scr=tpick]')].map(e=>e.dataset.v+':'+e.getAttribute('aria-pressed')).join(),off:document.querySelector('#scr [data-scr=tapply]').disabled})"
    r = await g.ev(TB); need(r == {'img': 'ws/table-1.webp', 'on': 'plank:false,oak:true', 'off': True}, 'экран стола: ' + str(r))
    await g.click('#scr [data-scr="tpick"][data-v="plank"]'); await g.wait(200); r = await g.ev(TB); need(r == {'img': 'ws/table-0.webp', 'on': 'plank:true,oak:false', 'off': False}, 'примерка: ' + str(r)); need((await prog(g))['table'] == 'auto', 'примерка записала стол')
    await g.tap('tcancel'); await g.wait(420); need(await g.scr() == 'settings' and 'Стол: Дубовый' in await g.tx('#scr [data-scr="table"]') and (await prog(g))['table'] == 'auto', '«Отмена» сменила стол')
    await g.tap('table'); await g.wait(420); await g.click('#scr [data-scr="tpick"][data-v="plank"]'); await g.wait(200); await g.p.keyboard.press('Escape'); await g.wait(420); need((await prog(g))['table'] == 'auto', '«Назад» применил примерку')
    await g.tap('table'); await g.wait(420); need((await g.ev(TB))['on'] == 'plank:false,oak:true', 'примерка осталась после «Назад»'); await g.click('#scr [data-scr="tpick"][data-v="plank"]'); await g.wait(200); await g.tap('tapply'); await g.wait(420)
    need(await g.scr() == 'settings' and 'Стол: Дощатый' in await g.tx('#scr [data-scr="table"]') and (await prog(g))['table'] == 'plank', '«Применить» не сменило стол: ' + str((await prog(g))['table']))
    await g.reload(); pr = await prog(g); need(pr['table'] == 'plank' and pr['name'] == v and pr['items'] == ['star20'], 'после перезапуска: ' + str({k: pr.get(k) for k in ('table', 'name', 'items')}))
    await g.ev("__tiles.openScreen('home')"); await g.wait(500); need(await g.ev("[...document.querySelectorAll('#scr .home-art image')].map(e=>e.getAttribute('href')).filter(h=>/table-/.test(h)).join()") == 'ws/table-0.webp', 'в мастерской стоит не выбранный стол')
    # стол в сцене ведёт в игру
    await g.wait(400); await g.click('#scr .ws-hot[data-scr="play"]'); await g.wait(400); need(await g.scr() is None and (await g.st())['mode'] == 'main', 'стол не открыл игру'); await c.close()
    # новичок: полки, печи с темами и выбора стола ещё нет — кнопками они не притворяются
    g, c = await opened(b, e, q='?lang=ru', ls=BEST % 3, home=True); r = await g.ev(HOTS); need(sorted((q['a'], q['to']) for q in r['l']) == [('awards', 'top'), ('play', '')], 'новичок: предметы сцены ' + str(r['l']))
    need([q['to'] for q in r['nav']] == ['1'], 'новичок: «Горницы» ещё нет, стрелка одна — к двери: ' + str(r['nav']))
    await g.tap('settings'); await g.wait(420); need(not await g.ev("!!document.querySelector('#scr [data-scr=table]')") and await g.ev("!!document.querySelector('#scr [data-scr=name]')"), 'новичок: в настройках есть выбор стола или нет имени'); need('items' not in await prog(g), 'новичку выдано украшение'); await c.close()
    # порог пройден победой: 19 звёзд и победа на №10 — украшение и одно событие
    ls19 = "(()=>{const o=" + (BEST % 10) + ";o['tiles-progress'].best[1].s=3;return o})()"
    g, c = await opened(b, e, q='?level=10', ls=ls19); need(await g.ev("PURE.campStars(JSON.parse(localStorage.getItem('tiles-progress')))") == 19 and 'items' not in await prog(g), 'исходные звёзды: ' + str(await g.ev("PURE.campStars(JSON.parse(localStorage.getItem('tiles-progress')))")))
    await g.solve(); await g.won(); need((await prog(g)).get('items') == ['star20'], 'победа не выдала украшение: ' + str((await prog(g)).get('items'))); ev = [x for x in await logs(g) if x['e'] == 'reward_granted' and 'star_item' in str(x)]; need(len(ev) == 1 and 'star20' in str(ev[0]), 'событие украшения: ' + str(ev)); await c.close()
    # порог пройден победой без шага мастерской (№9): карточка показывает украшение на его стене и называет его
    ls9 = "(()=>{const o=" + (BEST % 9) + ";o['tiles-progress'].best[1].s=3;o['tiles-progress'].best[3].s=2;return o})()"
    g, c = await opened(b, e, q='?level=9&lang=ru', ls=ls9); need(await g.ev("PURE.campStars(JSON.parse(localStorage.getItem('tiles-progress')))") == 19, 'исходные звёзды для №9')
    await g.solve(); await g.won(b=True); need((await prog(g)).get('items') == ['star20'], '№9: украшение не выдано'); await g.wait(1300)
    r = await g.ev("(()=>{const l=[...document.querySelectorAll('#g-card svg.ws')],s=l[l.length-1];return {wall:s.dataset.wall,herbs:[...s.querySelectorAll('image')].some(i=>/herbs/.test(i.getAttribute('href')||i.dataset.h||'')),label:s.getAttribute('aria-label')||''}})()")
    need(r['wall'] == '1' and r['herbs'] and 'пучок трав' in r['label'], '№9: карточка не показала украшение у двери: ' + str(r)); need('За звёзды: пучок трав у двери' in await g.text(), '№9: украшение не названо: ' + await g.text()); await c.close()
    # победа без шага и без украшения в главе 2 (№12): карточка открывает «Горницу» с панно главы и новой клеткой
    g, c = await opened(b, e, q='?level=12&lang=ru', ls=BEST % 12); await whole_b(g); await g.wait(1300)
    r = await g.ev("(()=>{const l=[...document.querySelectorAll('#g-card svg.ws')],s=l[l.length-1];return {wall:s.dataset.wall,cells:s.querySelectorAll('#wc-panno2 .tile').length,ring:s.querySelectorAll('#wc-panno2 .tile.ring').length}})()"); need(r == {'wall': '2', 'cells': 2, 'ring': 1}, '№12: карточка победы главы 2: ' + str(r)); await c.close()
    # WS-07: игрок сам выбрал дощатый стол; финал главы 2 (№25) дарит стол «Гжель» — он ставится сам и виден на карточке и в мастерской
    g, c = await opened(b, e, q='?level=25&lang=ru', ls=BEST % 25); await g.ev("(()=>{const p=JSON.parse(localStorage.getItem('tiles-progress'));p.table='plank';localStorage.setItem('tiles-progress',JSON.stringify(p))})()"); await g.reload()
    need((await prog(g))['table'] == 'plank', 'выбор стола не записан'); await whole_b(g); await g.wait(1300); pr = await prog(g); need(pr['table'] == 'auto' and await g.ev("PURE.tableOf(JSON.parse(localStorage.getItem('tiles-progress')))") == 'gzhel', 'подаренный стол не поставлен: ' + str(pr['table']))
    need(await g.ev("(()=>{const l=[...document.querySelectorAll('#g-card svg.ws')],s=l[l.length-1];return s.dataset.wall==='0'&&[...s.querySelectorAll('image')].some(i=>/table-2/.test(i.getAttribute('href')||''))})()"), 'на карточке №25 не стол «Гжель»')
    await g.click('#g-card [data-act="home"]'); await g.until("__tiles.scr()==='home'", what='мастерская'); await g.tap('settings'); await g.wait(420); need('Стол: Гжель' in await g.tx('#scr [data-scr="table"]'), 'настройки: ' + await g.tx('#scr [data-scr="table"]'))
    await g.tap('table'); await g.wait(420); need(await g.ev("[...document.querySelectorAll('#scr [data-scr=tpick]')].map(e=>e.dataset.v).join()") == 'plank,oak,gzhel', 'в выборе стола нет прежних'); await c.close()
    # EN
    g, c = await opened(b, e, q='?lang=en', ls=BEST % 12, home=True); await g.tap('settings'); await g.wait(420); need(re.match(r'^Name: [A-Z][a-z]+ [A-Z][a-z]+( [A-Z][a-z]+)? \d{1,2}$', await g.tx('#scr [data-scr="name"]')) and 'Table: Oak' in await g.tx('#scr [data-scr="table"]'), 'EN: ' + await g.tx('#scr')); await c.close()
async def s_walls(b, e):
    """WS-08, WS-04, WS-06, WS-11: мастерская открывается на стене «Мастерская»; стрелки ведут к «У двери» и в «Горницу» и обратно, по кругу не идут; дверь открывает «Уровни», панно в горнице — «Награды», доска и табличка не кнопки; возврат с экрана — на ту же стену, новый вход — на стену 0; жест, клавиатура, сокращённое движение; без иллюстраций стены стоят в базовом виде и игра работает"""
    T = "document.querySelector('#scr-t').textContent"; NAVS = "[...document.querySelectorAll('#scr .ws-nav')].map(e=>e.dataset.v+':'+e.getAttribute('aria-label')).join('|')"
    g, c = await opened(b, e, q='?lang=ru', ls=BEST % 47, home=True); need(await g.scr() == 'home' and await g.ev(WALL) == 0 and await g.ev(T) == 'Мастерская', 'мастерская открылась не на стене 0')
    need(await g.ev(NAVS) == '1:К стене «У двери»|2:К стене «Горница»', 'стрелки на стене 0: ' + await g.ev(NAVS))
    # к двери: одна стрелка обратно, по кругу хода нет; дверь — единственный активный предмет
    await g.tap('wall', v=1); need(await g.ev("document.querySelectorAll('#scr .home-art > svg').length") == 2, 'смена стены без движения'); await g.until(WALL + '===1', what='стена «У двери»')
    need(await g.ev(T) == 'У двери' and await g.ev(NAVS) == '0:К стене «Мастерская»', 'у двери: ' + await g.ev(T) + ' / ' + await g.ev(NAVS)); need('У двери' in await g.ev("document.getElementById('live').textContent"), 'стена не объявлена')
    r = await g.ev(HOTS); need([(q['a'], q['label']) for q in r['l']] == [('path', 'Дверь. Уровни')], 'предметы у двери: ' + str(r['l'])); need(not r['hit'] and not r['out'] and not r['small'], 'зоны у двери: ' + str(r))
    need(await g.ev("PURE.say('ru','rank',{r:PURE.rankOf(PURE.points(JSON.parse(localStorage.getItem('tiles-progress'))))})") in await g.ev("document.querySelector('#scr .ws-plaque').textContent"), 'на табличке не звание игрока')
    await g.wait(400); await g.click('#scr .ws-hot[data-scr="path"]'); await g.wait(450); need(await g.scr() == 'path', 'дверь не открыла «Уровни»'); await g.p.keyboard.press('Escape'); await g.wait(450)
    need(await g.scr() == 'home' and await g.ev(WALL) == 1, 'с «Уровней» вернулись не к двери')
    # в горницу: через мастерскую, три панно — три кнопки в «Награды»
    await g.tap('wall', v=0); await g.until(WALL + '===0', what='стена «Мастерская»'); await g.tap('wall', v=2); await g.until(WALL + '===2', what='стена «Горница»')
    need(await g.ev(T) == 'Горница' and await g.ev(NAVS) == '0:К стене «Мастерская»', 'в горнице: ' + await g.ev(NAVS)); r = await g.ev(HOTS)
    need([(q['a'], q['to']) for q in r['l']] == [('awards', 'top')] * 3 and all(k in r['l'][i]['label'] for i, k in enumerate(('Гжель', 'Хохлома', 'Городец'))), 'панно в горнице: ' + str(r['l'])); need(not r['hit'] and not r['out'] and not r['small'], 'зоны в горнице: ' + str(r))
    n = await g.ev("[2,3,4].map(i=>document.querySelectorAll('#wh-panno'+i+' .tile').length)"); need(n == [15, 15, 6], 'клеток панно глав 2–4 в рамах: ' + str(n))     # пройдено 46: главы 2 и 3 целиком, в главе 4 шесть
    need(await g.ev("document.querySelectorAll('#scr .home-art .ws-panno .tile').length") == 36, 'в горнице оказалось и панно главы 1')
    await g.wait(400); await g.click('#scr .ws-hot[data-scr="awards"]'); await g.wait(450); need(await g.scr() == 'awards', 'панно в горнице не открыло «Награды»'); await g.p.keyboard.press('Escape'); await g.wait(450); need(await g.ev(WALL) == 2, 'с «Наград» вернулись не в горницу')
    # в раме стены 0 — панно главы 1 целиком
    await g.tap('wall', v=0); await g.until(WALL + '===0', what='стена «Мастерская»'); need(await g.ev("document.querySelectorAll('#wh-panno .tile').length") == 10, 'в раме стены 0 не панно главы 1')
    # события: каждая смена стены записана
    ev = [(x['wall'], x['how']) for x in await logs(g) if x['e'] == 'wall_open']; need(ev == [(1, 'arrow'), (0, 'arrow'), (2, 'arrow'), (0, 'arrow')], 'события смены стены: ' + str(ev))
    # жест по сцене: влево — к стене справа, предмет под пальцем не срабатывает; у края стены дальше хода нет
    a = await g.ev("(()=>{const r=document.querySelector('#scr .home-art').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()"); y = a[1] + a[3] * .75
    await g.p.mouse.move(a[0] + a[2] * .8, y); await g.p.mouse.down(); await g.p.mouse.move(a[0] + a[2] * .3, y + 4, steps=4); await g.p.mouse.up(); await g.until(WALL + '===2', what='жест влево — «Горница»'); need(await g.scr() == 'home', 'жест нажал предмет под пальцем')
    await g.wait(450); await g.p.mouse.move(a[0] + a[2] * .8, y); await g.p.mouse.down(); await g.p.mouse.move(a[0] + a[2] * .3, y, steps=4); await g.p.mouse.up(); await g.wait(500); need(await g.ev(WALL) == 2 and await g.scr() == 'home', 'жест у крайней стены что-то сделал')
    await g.p.mouse.move(a[0] + a[2] * .3, y); await g.p.mouse.down(); await g.p.mouse.move(a[0] + a[2] * .8, y, steps=4); await g.p.mouse.up(); await g.until(WALL + '===0', what='жест вправо — «Мастерская»')
    # клавиатура: стрелка — кнопка, фокус после смены остаётся на стрелке
    await g.wait(450); await g.p.keyboard.press('Tab'); await g.ev("document.querySelector('#scr .ws-nav[data-v=\"1\"]').focus();0"); await g.p.keyboard.press('Enter'); await g.until(WALL + '===1', what='стена с клавиатуры')
    need(await g.ev("document.activeElement.classList.contains('ws-nav')"), 'после смены стены фокус ушёл со стрелки')
    # новый вход — снова стена 0
    await g.ev("__tiles.closeScreen(true);__tiles.openScreen('home');0"); await g.wait(500); need(await g.ev(WALL) == 0, 'новый вход в мастерскую открыл не стену 0'); await c.close()
    # сокращённое движение: стена стоит сразу
    g, c = await opened(b, e, q='?lang=ru', ls=BEST % 47, home=True, reduced_motion='reduce'); await g.tap('wall', v=2); need(await g.ev(WALL) == 2, 'при сокращённом движении стена сдвигается'); await c.close()
    # иллюстрации недоступны: базовый вид на всех стенах, каждый файл запрошен один раз, игра работает
    c = await b.new_context(viewport={'width': 375, 'height': 812}); seen = []; await c.route('**/ws/*.webp', lambda r: r.abort()); c.on('request', lambda r: seen.append(r.url.split('/')[-1]) if '/ws/' in r.url else None)
    g, c = await opened(b, e, q='?lang=ru', ls=BEST % 47, home=True, ctx=c); need(await g.scr() == 'home', 'без иллюстраций мастерская не открылась')
    for wl in (1, 0, 2):
        await g.tap('wall', v=wl); await g.until(WALL + f'==={wl}', what=f'стена {wl} без иллюстраций'); need(await g.ev("document.querySelector('#scr .home-art > svg').classList.contains('ws-off')"), f'стена {wl}: без иллюстраций не базовый вид')
    await g.wait(800); need(seen and len(seen) == len(set(seen)), f'иллюстрации запрошены повторно: {len(seen)} запросов на {len(set(seen))} файлов')
    need(await g.ev("[...document.querySelectorAll('#scr .ws-hot')].length") == 3, 'без иллюстраций пропали активные предметы')
    await g.tap('wall', v=0); await g.until(WALL + '===0', what='стена 0 без иллюстраций'); await g.tap('play'); await g.wait(400); need(await g.scr() is None and (await g.st())['mode'] == 'main', 'без иллюстраций игра не открылась')
    m = [x for x in await g.ev(STEP) if x['t'] == 'pair'][0]; await g.pair(m['a'], m['b']); await g.act('home'); await g.until("__tiles.scr()==='home'", what='мастерская после хода'); need(await g.ev(WALL) == 0, 'без иллюстраций мастерская после хода'); await c.close()
async def s_final60(b, e):
    """Приложение Д, №60, WS-05: первая победа на №60 показывает печь до верха на стене 0; «Мастерская восстановлена» — один раз при входе в мастерскую, закрывается одним нажатием и продолжению не мешает; прошедший №60 раньше экрана не видит"""
    async def win60(g):
        for _ in range(4):
            mv = await g.ev(STEP); await g.ev('__tiles.play(' + json.dumps(mv[:-1]) + ')'); await g.wait(500); m = mv[-1]; await g.pair(m['a'], m['b']); k = await g.ev("(()=>{const m=__tiles.cur().multi;return m?[m.i,m.list.length]:[0,1]})()")
            if k[0] == k[1] - 1: break
            await g.until(f"{PART}==={k[0] + 1}&&!document.querySelector('.pass')", what='следующее поле'); await g.wait(400)
        await g.won(b=True)
    g, c = await opened(b, e, q='?level=60&lang=ru', ls=BEST % 60); await win60(g)
    need(await g.ev("(e=>e&&e.dataset.wall)(document.querySelector('#g-card svg.ws:last-of-type'))") == '0', 'шаг №60 показан не на стене 0'); need(await g.ev("[...document.querySelectorAll('#g-card svg.ws:last-of-type image')].some(i=>/stove-3/.test(i.getAttribute('href')))"), 'на карточке №60 печь не до верха')
    need(await g.scr() is None and 'fin' not in (await prog(g))['seen'], 'экран финала показан поверх карточки победы')
    await g.wait(1300); await g.click('#g-card [data-act="home"]'); await g.until("__tiles.scr()==='fin'", what='«Мастерская восстановлена»'); await g.wait(300)
    need(await g.ev("document.querySelector('#scr-t').textContent") == 'Мастерская восстановлена' and await g.ev("document.querySelectorAll('#scr .scr-in button').length") == 1, 'экран финала: ' + await g.tx('#scr'))
    need(await g.ev("(e=>e&&e.dataset.wall)(document.querySelector('#scr .tb-art svg'))") == '0', 'на экране финала не стена 0'); need((await prog(g))['seen'].get('fin') == 1, 'показ финала не записан')
    r = await g.p.evaluate(OVER) + await g.p.evaluate(FIT, '#scr .scr-in .go'); need(not r, 'экран финала: ' + str(r[:3]))
    await g.tap('close'); await g.wait(450); need(await g.scr() == 'home' and await g.ev(WALL) == 0, 'финал закрылся не в мастерскую'); need(len([x for x in await logs(g) if x['e'] == 'ws_final']) == 1, 'событие финала не одно')
    await g.ev("__tiles.closeScreen(true);__tiles.openScreen('home');0"); await g.wait(450); need(await g.scr() == 'home', 'финал показан второй раз'); await g.reload(); await g.ev("__tiles.openScreen('home');0"); await g.wait(450); need(await g.scr() == 'home', 'финал показан после перезапуска'); await c.close()
    # продолжение не задерживается: «Играть №61» с карточки открывает расклад, экран финала ждёт входа в мастерскую
    g, c = await opened(b, e, q='?level=60&lang=en', ls=BEST % 60); await win60(g); await g.wait(1300); await g.click('#g-card [data-act="next"]'); await g.until("!__tiles.card()&&__tiles.cur().lvl===61", what='расклад №61'); need(await g.scr() is None, 'финал встал перед следующим раскладом')
    await g.click('#g-frame [data-act="home"]'); await g.until("__tiles.scr()==='fin'", what='финал при входе в мастерскую'); need(await g.ev("document.querySelector('#scr-t').textContent") == 'The workshop is restored', 'EN: ' + await g.tx('#scr-t'))
    await g.p.keyboard.press('Escape'); await g.wait(450); need(await g.scr() == 'home', '«Назад» с экрана финала ведёт не в мастерскую'); await c.close()
    # игрок, прошедший №60 до этой графики: сцена сразу итоговая, экрана и цепочки наград нет
    g, c = await opened(b, e, q='?lang=ru', ls=BEST % 61, home=True); need(await g.scr() == 'home' and (await prog(g))['seen'].get('fin') == 1, 'прошедшему №60 раньше показан экран финала'); need(not [x for x in await logs(g) if x['e'] in ('ws_final', 'reward_granted')], 'догоняющий показ записал событие')
    need(await g.ev("[...document.querySelectorAll('#scr .home-art image')].some(i=>/stove-3/.test(i.getAttribute('href')))"), 'у прошедшего №60 печь не до верха'); await c.close()
async def s_week7(b, e):
    """DY-09: за неделю семь разных силуэтов заказа по дню недели UTC, у каждого 12 пар, имя раздачи с формой; поле в пяти окнах UI-15 не мельче, чем у «Ступеней», и целиком в окне; победа даёт участок рамы; название формы есть в паузе; начатый заказ назавтра доигрывается на своей форме"""
    BOX = """(()=>{const l=[...document.querySelectorAll('#g-board .tile')].map(e=>e.getBoundingClientRect());return {n:l.length,w:Math.min(...l.map(r=>r.width)),out:l.filter(r=>r.left<-.5||r.top<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5).length}})()"""
    g, c = await opened(b, e, q='?level=6', ls=BEST % 6); k0 = await g.ev("Math.max(0,Math.round((Date.parse(PURE.ORD_FROM)-Date.parse(__tiles.utcDay()))/864e5))"); seen = {}; size = {}; names = set()
    for k in range(k0, k0 + 7):
        await g.ev(f"window.name=String({k}*864e5)"); await g.reload()
        if (await g.st())['card'] == 'done': await g.act('exit'); await g.wait(700)
        d = await g.ev('__tiles.utcDay()'); wd = await g.ev(f"new Date('{d}T00:00:00Z').getUTCDay()"); await order_go(g); cur = await g.ev('__tiles.cur()'); want = 1 if wd == 2 else 100 + wd
        need(cur['sil'] == want and f':s{want}:' in cur['deck'] and cur['deck'].startswith('order:1:' + ('1' if wd == 2 else '2') + ':'), f'{d}: форма {cur["sil"]}, раздача {cur["deck"]}'); seen[wd] = cur['sil']
        for w, h in FIVE:
            await g.p.set_viewport_size({'width': w, 'height': h}); await g.settled([w, h]); r = await g.ev(BOX); need(r['n'] == 24 and not r['out'], f'{d} {w}×{h}: плиток {r["n"]}, за окном {r["out"]}'); size[(wd, w, h)] = r['w']
        await g.p.set_viewport_size({'width': 375, 'height': 812}); await g.settled([375, 812])
        await g.act('menu'); await g.until("__tiles.card()==='menu'", what='пауза'); t = await g.text(); nm = await g.ev(f"PURE.orderSilOf({want}).name"); need('Заказ дня · ' + nm in t, f'{d}: в паузе нет формы «{nm}»: ' + t); names.add(nm); await g.act('close'); await g.wait(400)
        if k < k0 + 6: await order_win(g); o = await ords(g); need(len(o['parts']['frame']) == min(3, k - k0 + 1) and d in o['best'], f'{d}: рама {o["parts"]}')
    need(len(set(seen.values())) == 7 and len(names) == 7, 'за неделю не семь форм: ' + str(seen))
    for (wd, w, h), v in size.items(): need(v >= size[(2, w, h)] - .5, f'день {wd} {w}×{h}: плитка {v:.1f} мельче, чем у «Ступеней» {size[(2, w, h)]:.1f}')
    # начатый заказ: назавтра он продолжается на своей форме, сегодняшний — на своей
    await real_move(g); old = await g.ev('__tiles.cur()'); await next_day(g); await order_card(g); await g.act('orderGo'); await g.until("__tiles.mode()==='day'&&!__tiles.card()", what='прежний заказ'); cur = await g.ev('__tiles.cur()')
    need(cur['sil'] == old['sil'] and cur['deck'] == old['deck'] and await g.ev('PURE.moves(__tiles.state()).length') == 1, 'начатый заказ переехал: ' + str(cur)); await c.close()
async def s_week(b, e):
    """проверка этапа 3, п. 2 и п. 4: семь дат с выполненным заказом настоящим путём победы дают «Неделю у печи», счётчик в «Наградах» идёт по заказам; карточка вчерашней победы на новую дату не открывается (UI-02)"""
    g, c = await opened(b, e, q='?level=6', ls=BEST % 6)
    for k in range(7):
        if k:
            await g.ev(f"window.name=String({k}*864e5)"); await g.reload(); s = await g.st(); need(s['mode'] == 'main' and s['card'] is None, f'дата {k + 1}: игрока встречает карточка прошлой победы: {s}')
        await order_go(g); await order_win(g); p = await prog(g); need(p['days'] == k + 1 and ('week' in p['marks']) == (k == 6), f'дата {k + 1}: дней {p["days"]}, знаки {list(p["marks"])}')
        if k == 5:
            await g.reload(); await g.until("__tiles.card()==='done'", what='карточка победы в день победы'); await g.click('#g-card .b-home, #g-card [data-act="home"]'); await g.until("__tiles.scr()==='home'", what='мастерская'); await g.tap('awards'); await g.wait(420)
            need(await g.scr() == 'awards', 'не открылись «Награды»'); t = await g.ev("document.getElementById('scr').textContent"); need('6 из 7' in t, '«Награды» не считают дни заказов: ' + t[-400:])
    need((await ords(g))['n'] == 7, 'заказов не семь'); ev = await logs(g); need([x for x in ev if x['e'] == 'reward_granted' and x.get('kind') == 'mark:week'], 'награда «Неделя у печи» не записана'); await c.close()
async def s_olddeal(b, e):
    """§15.1, §15.2 (проверка этапа 3, п. 3, 9д): незаконченный расклад дня сборки cf0fbe8 не теряется — он продолжается с того же хода, карточка заказа предлагает доиграть его с прежней наградой, заказ занимает его место только после подтверждения, «Отмена» возвращает; доигранный расклад кладёт узор в прежнее панно, заказ остаётся отдельным"""
    fix = json.dumps(json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tests', 'fixtures', 'day-cf0fbe8.json'), encoding='utf-8'))['ls']); rec = json.loads(json.loads(fix)['tiles-day'])
    g, c = await opened(b, e, ls=fix); s = await g.st(); need(s['mode'] == 'day' and await g.ev('PURE.moves(__tiles.state()).length') == len(rec['moves']) and await g.ev('__tiles.cur().id') == rec['id'], 'расклад дня прежней сборки не продолжен: ' + str(s))
    need('Заказ дня' not in await g.text('#g-frame'), 'прежний расклад дня назван заказом'); await g.act('exit'); await g.wait(700); await order_card(g); t = await g.text(); acts = await g.ev(ACTS)
    need('расклад дня прежней версии' in t and 'dayOld' in acts and 'orderNew' in acts and 'orderGo' not in acts, 'карточка заказа о начатом раскладе молчит: ' + str(acts) + ' ' + t)
    await g.act('orderNew'); await g.until("__tiles.card()==='orderSwap'", what='подтверждение замены'); t = await g.text(); need('займёт его место' in t and await g.ev(ACTS) == ['orderSwapDo', 'dayOld', 'orderBack'] and 'Отмена' in t, 'подтверждение замены: ' + str(await g.ev(ACTS)) + ' ' + t)
    await g.act('orderBack'); await g.until("__tiles.card()==='order'", what='возврат к карточке заказа'); need(json.loads(await g.ls('tiles-day'))['id'] == rec['id'], 'отмена стёрла прежний расклад')
    await g.act('dayOld'); await g.until("__tiles.mode()==='day'&&!__tiles.card()", what='прежний расклад дня'); need(await g.ev('PURE.moves(__tiles.state()).length') == len(rec['moves']), 'расклад начат заново')
    await g.ev("__tiles.play(PURE.solve(__tiles.state(),200000).moves)"); await g.until("__tiles.card()==='done'", what='победа прежнего расклада'); await g.wait(300)
    # замечание итоговой приёмки 1: карточка не обещает завтрашний узор — завтра будет заказ дня
    t = await g.text(); need('Узор добавлен в «Первое панно». Дальше каждый день — заказ дня.' in t.replace('\n', ' ') and 'Завтра' not in t, 'победа прежнего расклада дня обещает завтрашний узор: ' + t)
    pn = json.loads(await g.ls('tiles-panno') or 'null'); need(pn and [x['m'] for x in pn['got']] == [17, rec['m']], 'узор не попал в прежнее панно: ' + str(pn)[:200]); o = await ords(g); need(not o or not o['parts'], 'прежний расклад выдал участок рамы: ' + str(o))
    await g.act('exit'); await g.wait(700); await order_card(g); t = await g.text(); need('прежней версии' not in t and 'orderGo' in await g.ev(ACTS), 'после победы карточка всё ещё о прежнем раскладе: ' + t)
    await g.act('orderGo'); await g.until("__tiles.mode()==='day'&&!__tiles.card()", what='заказ'); await g.wait(500); await order_win(g); o = await ords(g); need(len(o['parts']['frame']) == 1 and len(json.loads(await g.ls('tiles-panno'))['got']) == 2, 'заказ после прежнего расклада: ' + str(o)); await c.close()
    # замена: только после подтверждения
    g, c = await opened(b, e, ls=fix); await g.act('exit'); await g.wait(700); await order_card(g); await g.act('orderNew'); await g.until("__tiles.card()==='orderSwap'", what='подтверждение замены'); need(json.loads(await g.ls('tiles-day'))['id'] == rec['id'], 'запись стёрта до подтверждения')
    await g.act('orderSwapDo'); await g.until("__tiles.mode()==='day'&&!__tiles.card()", what='заказ вместо прежнего расклада'); await g.wait(600); r = json.loads(await g.ls('tiles-day')); need(r.get('ov') == 1 and r['id'] != rec['id'], 'заказ не начат: ' + str(r)[:120])
    ev = await logs(g); need([x for x in ev if x['e'] == 'order_swap' and x.get('old') == 1], 'замена не записана'); await c.close()
async def s_wsquiet(b, e):
    """проверка этапа 3, пп. 9б, 9в, 9г: без сети пары последней четверти поля не перезапрашивают иллюстрации мастерской — каждая запрошена один раз, дальше только расписание; игроку с золотой рамой заранее грузится его рама; ссылка на будущую дату говорит, что день не наступил"""
    g, c = await opened(b, e, q='?level=7', ls=BEST % 7); seen = []; g.p.on('request', lambda r: seen.append(r.url.split('/')[-1]) if '/ws/' in r.url else None); await g.p.route('**/ws/*.webp', lambda r: r.abort())
    async def tail(mv, k):
        await g.ev('__tiles.play(' + json.dumps(mv[:-k]) + ')'); await g.wait(500)
        for m in mv[-k:-1]: await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(500)
    mv = await g.ev(STEP); need(len(mv) > 12, 'мало ходов'); await tail(mv, 5); await g.wait(800)
    need(seen and len(seen) == len(set(seen)), f'иллюстрации запрошены повторно: {len(seen)} запросов на {len(set(seen))} файлов'); await c.close()
    # золотая рама: то, что покажет карточка победы, загружено до неё
    g, c = await opened(b, e, q='?level=7', ls=(BEST % 7)[:-5] + "," + ORDS(3) + "}})()"); seen = []; g.p.on('request', lambda r: seen.append(r.url.split('/')[-1]) if '/ws/' in r.url else None)
    mv = await g.ev(STEP); await tail(mv, 4); await g.wait(1200); before = set(seen); need(before, 'иллюстрации не запрошены заранее')
    m = mv[-1]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.won(b=True); await g.wait(800); need(set(seen) <= before, 'карточке победы понадобились незагруженные иллюстрации: ' + str(sorted(set(seen) - before))); await c.close()
    # ссылка на будущую дату
    g, c = await opened(b, e, q='?order=2031-01-01', ls=BEST % 7); await g.until("__tiles.card()==='order'", what='карточка заказа по ссылке'); t = await g.text(); need('ещё не наступил' in t and '01.01.31' in t and 'закрыт' not in t, 'текст про будущую дату: ' + t); await c.close()
async def s_sidecaps(b, e):
    """UI-06 (проверка этапа 3, пп. 6 и 7): «Домой» и «Пауза» подписаны и в боковой рамке (844×390, 568×320, 812×375) на двух языках; подпись не мельче 14, внутри окна, на поле не заходит; в низкой вертикальной рамке кнопки шапки на поле не заходят"""
    CAPS = "(()=>{const o=[],f=document.querySelector('#g-frame');for(const a of ['home','menu']){const b=f.querySelector('g.btn[data-act='+a+']'),c=b&&b.querySelector('.b-cap');if(!c){o.push(a+': нет подписи');continue}const r=c.getBoundingClientRect(),h=b.querySelector('.hit').getBoundingClientRect();if(+c.getAttribute('font-size')<14)o.push(a+': мелко');if(r.left<3.5||r.right>innerWidth-3.5||r.top<0||r.bottom>innerHeight)o.push(a+': за краем');if(h.width<43.5||h.height<43.5)o.push(a+': цель меньше 44');for(const t of document.querySelectorAll('.tile .t-face')){const q=t.getBoundingClientRect();if(Math.min(r.right,q.right)-Math.max(r.left,q.left)>.5&&Math.min(r.bottom,q.bottom)-Math.max(r.top,q.top)>.5){o.push(a+': на плитке');break}}}return o})()"
    for lang in ('ru', 'en'):
        for w, h in ((844, 390), (568, 320), (812, 375), (440, 546), (320, 568)):
            g, c = await opened(b, e, w, h, q=f'?level=47&lang={lang}', ls=BEST % 47); bad = await g.ev(CAPS); need(not bad, f'{w}×{h} {lang}: {bad}'); await c.close()
async def s_ordnarrow(b, e):
    """проверка этапа 3, п. 9е: на 320×568 текст карточки заказа идёт под участками рамы на всю ширину — не больше трёх строк, каждая шире половины карточки"""
    for lang in ('ru', 'en'):
        g, c = await opened(b, e, 320, 568, q=f'?level=6&lang={lang}', ls=BEST % 6); await order_card(g); await g.wait(500)
        r = await g.ev("(()=>{const l=[...document.querySelectorAll('#g-card .ws-line')].map(x=>x.getBoundingClientRect()),p=document.querySelector('#g-card .ord-p').getBoundingClientRect();return [l.length,Math.round(Math.max(...l.map(x=>x.width))),Math.round(l[0].left-p.left),l[0].top>=p.bottom]})()")
        need(1 <= r[0] <= 3 and r[1] > 150 and abs(r[2]) <= 2 and r[3], f'{lang}: текст карточки заказа зажат: строк {r[0]}, ширина {r[1]}, отступ от участков {r[2]}, под участками {r[3]}'); await c.close()
BON = '?level=6&flags=bonus:b,offers:on'
HASB = "!!document.querySelector('#g-card [data-act=bonus]')"
async def bon(g): return json.loads(await g.ls('tiles-bonus') or 'null')
async def real_move(g):
    m = (await g.ev(STEP))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(500)
async def next_day(g, k=1):
    await g.ev(f"window.name=String(+(window.name||0)+864e5*{k})"); await g.reload()
    if (await g.st())['card'] == 'done': await g.act('exit'); await g.wait(700)
async def offered(b, e, q=BON, ls=None, **k):
    """второй день с ходом и победа в заказе: карточка победы с предложением"""
    g, c = await opened(b, e, q=q, ls=ls or BEST % 6, **k); await order_go(g); await real_move(g); await order_win(g); first = await g.ev(HASB)
    await next_day(g); await order_go(g); await real_move(g); await order_win(g); return g, c, first
# ---------- рисунки версии 3 (ТЗ 3.2, TL-04…TL-07) ----------
COVER3 = """(async()=>{const flat=s=>'<style>*{color:#000}.ms{fill:none;stroke:#000;stroke-linecap:round;stroke-linejoin:round}.c2,.c3{fill:#000}.s2,.s3{stroke:#000}.cut{fill:#fff}.cl{fill:none;stroke:#fff;stroke-linecap:round;stroke-linejoin:round}</style><rect width="48" height="62" fill="#fff"/>'+s,out={},k=6,w=48*k,h=62*k;
 for(const i of [7,12,13,15,...Array.from({length:24},(_,j)=>43+j)]){const img=new Image();img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 48 62">'+flat(document.getElementById('m-'+i).innerHTML.replace('currentColor','#000'))+'</svg>');await img.decode();
  const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(img,0,0);const d=x.getImageData(0,0,w,h).data;let n=0;for(let q=0;q<d.length;q+=4)if(d[q]<128)n++;out[i]=Math.round(1000*n/(w*h))/10}
 return out})()"""
TILES3 = "(()=>{const c=__tiles.cur(),s=__tiles.state(),live=s.tiles.filter(t=>!s.gone[t.id]),u=[...document.querySelectorAll('.tile use.t-mot')].map(e=>e.getAttribute('href'));return {deck:c.deck,av:c.av,own:[...new Set(live.map(t=>t.face).filter(f=>f>=43))],tiles:live.length,ed:[...document.querySelectorAll('.tile use.t-ed')].map(e=>e.getAttribute('href')),old:u.filter(x=>/[op]$/.test(x)),lost:u.filter(x=>!document.querySelector(x)).length,theme:document.documentElement.dataset.theme}})()"
async def s_tiles3(b, e):
    """TL-04…TL-08, MP-07: новый расклад главы 2–4 раздаётся с узорами главы и кромкой главы на каждой плитке; глава 1 — без кромки и узоров глав; партия сборки 82728b3 продолжается со своими лицами, ходами и прежними рисунками без кромки и доигрывается до победы; доля пятна новых рисунков 35–55 %"""
    for n, tag, ch in ((12, ':c2', 'gzhel'), (30, ':c3', 'khokhloma'), (45, ':c4', 'gorodets')):
        g, c = await opened(b, e, 390, 844, q=f'?level={n}', ls=LEARNT); await g.settled(); q = await g.ev(TILES3)
        need(q['deck'].endswith(tag) and q['av'] == 5 and q['own'] and all(43 + 8 * (int(tag[2]) - 2) <= f < 51 + 8 * (int(tag[2]) - 2) for f in q['own']), f'№{n}: раздача без узоров своей главы: ' + str(q))
        need(len(q['ed']) == q['tiles'] and set(q['ed']) == {'#e-' + ch} and not q['old'] and not q['lost'] and q['theme'] == ch, f'№{n}: кромка или рисунки: ' + str({**q, 'ed': len(q['ed'])}))
        # кромка не ловит нажатия и не похожа на выбор: выбранная плитка одна, подсказка подсвечивает ровно пару
        a, z = (await g.ev('PURE.pairs(__tiles.state())[0]'))[:2]; await g.tile(a); need(await g.ev('__tiles.sel()') == a and await g.ev("document.querySelectorAll('.tile.sel').length") == 1, f'№{n}: выбор плитки с кромкой'); await g.tile(a)
        if n == 12:
            await g.solve(); await g.until("__tiles.cur().multi&&__tiles.cur().multi.i===1&&!__tiles.card()", what='второе поле'); await g.settled(); q2 = await g.ev(TILES3)
            need(q2['deck'].endswith(tag) and len(q2['ed']) == q2['tiles'] and not q2['lost'], 'второе поле без кромки: ' + str({**q2, 'ed': len(q2['ed'])})); await g.solve(); await g.won(True)
            # перезапуск страницы посреди партии главы: лица и кромка те же
            await c.close(); g, c = await opened(b, e, 390, 844, q=f'?level={n}', ls=LEARNT); await g.pair(*(await g.ev('PURE.pairs(__tiles.state())[0]'))[:2]); f0 = await g.ev(FACES); await g.reload(); await g.settled(); q3 = await g.ev(TILES3)
            need(await g.ev(FACES) == f0 and len(q3['ed']) == q3['tiles'] and q3['av'] == 5, 'после перезапуска партия главы изменилась: ' + str({**q3, 'ed': len(q3['ed'])}))
        if n == 45:
            cov = await g.ev(COVER3); bad = {k: v for k, v in cov.items() if not 34.5 <= v <= 55.5}; need(len(cov) == 28 and not bad, 'доля пятна вне 35–55 %: ' + str(bad))
        await c.close()
    g, c = await opened(b, e, 390, 844, q='?level=6', ls=LEARNT); await g.settled(); q = await g.ev(TILES3); need(not q['ed'] and not q['own'] and ':c' not in q['deck'] and q['av'] == 5, 'глава 1 с кромкой или узорами глав: ' + str(q)); await c.close()
    fix = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tests', 'fixtures', 'main-82728b3.json'), encoding='utf-8'))['games']
    for n in ('12', '30'):
        rec = fix[n]; ls = "{...(" + (BEST % int(n)) + "),'tiles-main':" + json.dumps(json.dumps(rec)) + "}"
        g, c = await opened(b, e, 390, 844, ls=ls); await g.until("__tiles.mode()==='main'&&__tiles.cur()&&__tiles.cur().id===" + json.dumps(rec['id']), what=f'партия №{n} прежней сборки'); await g.settled(); q = await g.ev(TILES3)
        need(json.loads(await g.ev(FACES))[2] == rec['faces'] and await g.ev('PURE.moves(__tiles.state()).length') == 3 and q['deck'] == rec['deck'] and q['av'] == 2, f'№{n}: партия прежней сборки изменилась: ' + str(q))
        geo = [f for f in set(rec['faces']) if f in (7, 12, 13, 15)]; live = await g.ev("(()=>{const s=__tiles.state();return [...new Set(s.tiles.filter(t=>!s.gone[t.id]).map(t=>t.face))]})()")
        need(not q['ed'] and not q['lost'] and set(q['old']) == {f'#m-{f}p' for f in geo if f in live}, f'№{n}: у прежней партии новые рисунки или кромка: ' + str(q))
        if n == '12':
            await g.solve(); await g.until("__tiles.cur().multi&&__tiles.cur().multi.i===1&&!__tiles.card()", what='второе поле прежней партии'); await g.settled(); q2 = await g.ev(TILES3); need(not q2['ed'] and not q2['own'] and q2['av'] == 2, 'второе поле прежней партии: ' + str(q2)); await g.solve(); await g.won(True)
            p = await prog(g); need('12' in p['best'] or 12 in p['best'], 'победа прежней партии не записана')
        await c.close()
async def s_lvnames(b, e):
    """«Уровни»: название расклада, которому тесно в клетке, сжимается по ширине и не обрывается; шрифты устройств разной ширины — поэтому теснота здесь вызвана разрядкой. Слишком длинное остаётся с многоточием."""
    Q = "(()=>{const l=[...document.querySelectorAll('#scr .nd-n')],k=l.filter(e=>e.style.transform).map(e=>+e.style.transform.slice(7,-1));return {n:l.length,cut:l.filter(e=>e.scrollWidth>e.clientWidth).length,fit:k.length,min:k.length?Math.min(...k):1,out:l.filter(e=>{const r=e.getBoundingClientRect(),p=e.parentElement.getBoundingClientRect();return r.left<p.left-.5||r.right>p.right+.5}).length,fs:Math.min(...l.map(e=>parseFloat(getComputedStyle(e).fontSize)))}})()"
    fits = 0
    async def when(g, cond, size):
        # ждать не срока, а итога пересчёта: окно нужной ширины и названия в ожидаемом состоянии; если не дождались, причину назовёт проверка ниже
        try: await g.p.wait_for_function(f"(()=>{{const r={Q};return innerWidth==={size}&&({cond})}})()", timeout=5000)
        except Exception: pass
        return await g.ev(Q)
    for w, h in ((320, 568), (360, 640), (560, 800)):
        g, c = await opened(b, e, w, h, ls=BEST % 62, home=True); await g.tap('path'); await g.wait(420); r0 = await g.ev(Q); need(r0['n'] >= 60 and not r0['cut'] and not r0['out'], f'{w}×{h}: названия на «Уровнях» обрезаны: {r0}')
        await g.p.add_style_tag(content='.nd-n{letter-spacing:.6px}'); await g.p.set_viewport_size({'width': w + 1, 'height': h}); r = await when(g, '!r.cut&&!r.out&&r.fit>0', w + 1)
        fits += r['fit']; need(not r['cut'] and not r['out'] and r['min'] >= .86 and r['fs'] >= 14, f'{w}×{h}: тесные названия обрезаны или вышли из клетки: {r}')
        await g.p.set_viewport_size({'width': 900, 'height': h}); r = await when(g, '!r.fit&&!r.cut', 900); need(not r['fit'] and not r['cut'], f'{w}×{h} → 900: сжатие не снято в широком окне: {r}')
        await g.p.add_style_tag(content='.nd-n{letter-spacing:4px}'); await g.p.set_viewport_size({'width': w, 'height': h}); r = await when(g, 'r.cut>=1&&!r.out', w); need(r['cut'] >= 1 and r['min'] >= .86 and not r['out'], f'{w}×{h}: слишком длинное название сжато сильнее 0,86 или вышло из клетки: {r}')
        await g.p.keyboard.press('Escape'); await g.wait(420); need(await g.scr() == 'home', '«Уровни» не закрылись'); await c.close()
    need(fits >= 1, 'ни одно название не понадобилось сжать: проверка сжатия ничего не проверила')
async def s_q42(b, e):
    """Q-42, MON-01, MON-02: в первый день с ходом предложения нет; во второй после заказа оно показано один раз — повторное открытие победы и повтор заказа второго не создают; выход в главу, рама и заказ на месте"""
    g, c, first = await offered(b, e); need(not first, 'предложение показано в первый активный день')
    need(await g.ev(HASB), 'во второй день после заказа предложения нет'); t = await g.text(); need('Сыграть ещё · 12 пар' in t and 'Заказ выполнен' in t and '2 из 3' in t, 'карточка: ' + t)
    b1 = await bon(g); d = await g.ev('__tiles.utcDay()'); need(b1['st'] == 'offered' and b1['id'] and b1['shown'] == d and len(b1['days']) == 2, str(b1))
    await g.reload(); await g.until("__tiles.card()==='done'", what='карточка после перезагрузки'); need(await g.ev(HASB), 'после перезагрузки предложение пропало'); need((await bon(g))['id'] == b1['id'], 'после перезагрузки другое предложение')
    await g.act('orderRe'); await g.until("__tiles.mode()==='day'&&!__tiles.card()", what='повтор заказа'); await g.wait(400); await order_win(g); need((await bon(g))['id'] == b1['id'], 'повтор заказа создал второе предложение')
    ev = await logs(g); need(len([x for x in ev if x['e'] == 'bonus_offer']) == 1, 'bonus_offer записан не один раз'); need(not [x for x in ev if x['e'] in ('ad_request', 'ad_open')], 'в 5А записан рекламный вызов')
    o = await ords(g); await g.act('exit'); await g.wait(700); s = await g.st(); need(s['mode'] == 'main' and s['lvl'] == 6, 'выход в главу: ' + str(s)); need(await ords(g) == o and len(o['parts']['frame']) == 2, 'рама изменилась: ' + str(o))
    # назавтра вчерашнее непринятое предложение не действует, новое — только после заказа
    await next_day(g); await order_card(g); need(not await g.ev(HASB), 'вчерашнее предложение осталось на карточке заказа'); await c.close()
    # без варианта б и без выключателя предложения нет ни у кого
    for q in ('?level=6', '?level=6&flags=bonus:b', '?level=6&flags=offers:on'):
        g, c, first = await offered(b, e, q=q); need(not first and not await g.ev(HASB), 'предложение без включения: ' + q); b0 = await bon(g)
        # пока проверка выключена, запись предложений не создаётся вовсе; с вариантом б без выключателя — пустая
        need((b0 is None) if 'bonus:b' not in q else (b0 is not None and b0['st'] == ''), f'{q}: запись предложений {b0}'); await c.close()
async def s_q43(b, e):
    """Q-43 (5А), Q-44, MON-01, MON-05, RK-14: бесплатное предложение открывает отдельную партию без плеера; она хранится отдельно от заказа и кампании, переживает перезагрузку и смену даты; победа не меняет раму, очки и звёзды; пока бонус не сыгран, нового предложения нет"""
    g, c, _ = await offered(b, e); o = await ords(g); pr = await prog(g); day = await g.ls('tiles-day'); main = await g.ls('tiles-main'); id0 = (await bon(g))['id']
    await g.click('#g-card [data-act="bonus"]'); await g.until("__tiles.mode()==='day'&&!__tiles.card()&&__tiles.cur().bn===1", what='бонусная партия'); await g.wait(600)
    s = await g.st(); need(s['n'] == 24 and s['cap'] == 2, str(s)); rec = json.loads(await g.ls('tiles-bonus-game')); need(rec['deck'].startswith('bonus:') and rec.get('bn') == 1 and rec['of'] == id0, 'запись бонуса: ' + str(rec)[:200])
    need(rec['deck'] != json.loads(day)['deck'] and await g.ls('tiles-day') == day and await g.ls('tiles-main') == main, 'бонус тронул запись заказа или кампании')
    need('Ещё' in await g.text('#g-frame'), 'шапка: ' + await g.text('#g-frame')); b1 = await bon(g); need(b1['st'] == 'started' and b1['src'] == 'free' and b1['id'] == id0, str(b1))
    need(await g.ev("document.querySelectorAll('#g-frame rect.slot').length") == 2, 'в бонусе не два места полки')
    await real_move(g); await g.reload(); s = await g.st(); need(s['mode'] == 'day' and await g.ev('__tiles.cur().bn===1&&PURE.moves(__tiles.state()).length') == 1, 'после перезагрузки бонус не продолжился: ' + str(s))
    # выход в главу и возврат на сохранённый ход; на следующую дату бонус доступен, а нового предложения нет
    await g.act('exit'); await g.wait(700); s = await g.st(); need(s['mode'] == 'main' and json.loads(await g.ls('tiles-main'))['moves'] == json.loads(main)['moves'], 'кампания изменилась: ' + str(s))
    await g.ev("window.name=String(+(window.name||0)+864e5*2)"); await g.reload(); await order_card(g); t = await g.text(); need('Продолжить ещё один расклад' in t, 'на карточке заказа нет начатого бонуса: ' + t)
    await g.act('orderGo'); await g.until("__tiles.mode()==='day'&&!__tiles.card()", what='заказ'); await g.wait(500); await real_move(g); await order_win(g); need((await bon(g))['id'] == id0 and (await bon(g))['st'] == 'started', 'при невыполненном бонусе создано новое предложение'); need('Продолжить ещё один расклад' in await g.text(), 'на победе нет начатого бонуса')
    o2 = await ords(g); pr2 = await prog(g)
    await g.click('#g-card [data-act="bonus"]'); await g.until("__tiles.cur().bn===1&&!__tiles.card()", what='возврат в бонус'); await g.wait(500); need(await g.ev('PURE.moves(__tiles.state()).length') == 1, 'бонус начат заново')
    await order_win(g); t = await g.text(); need('Расклад сложен' in t and 'не меняются' in t, 'победа бонуса: ' + t); b2 = await bon(g); need(b2['st'] == 'done' and b2['n'] == 1, str(b2))
    need(await ords(g) == o2, 'бонус изменил запись заказов'); pr3 = await prog(g); need(pr3['pts'] == pr2['pts'] and pr3['best'] == pr2['best'] and pr3.get('days') == pr2.get('days') and pr3['last'].get('day') == pr2['last'].get('day'), 'бонус изменил прогресс')
    await g.reload(); s = await g.st(); need(s['mode'] == 'main' or await g.scr() == 'home', 'после сыгранного бонуса перезагрузка не вернула в главу: ' + str(s))
    ev = await logs(g); need(len([x for x in ev if x['e'] == 'reward_granted' and x.get('kind') == 'bonus']) == 1 and len([x for x in ev if x['e'] == 'bonus_start' and not x.get('again')]) == 1, 'выдача или старт бонуса записаны не один раз')
    need(all(x.get('offer') == id0 for x in ev if x['e'] in ('bonus_offer', 'bonus_start') or x.get('kind') == 'bonus'), 'номер предложения в событиях разный (MON-02)'); await c.close()
VID = '?level=6&flags=bonus:v,offers:on,ads:test'
ADB = lambda k: f'#ad [data-ad="{k}"]'
HELD = "({ad:!!document.getElementById('ad'),on:__tiles.ad().on,hushed:__tiles.ad().hushed,inert:document.body.classList.contains('ad-on')&&getComputedStyle(document.getElementById('stage')).pointerEvents==='none'&&document.getElementById('stage').getAttribute('aria-hidden')==='true'})"
FREE = "({ad:!!document.getElementById('ad'),on:__tiles.ad().on,hushed:__tiles.ad().hushed,inert:document.body.classList.contains('ad-on')||[...document.body.children].some(e=>e.hasAttribute('inert')||e.getAttribute('aria-hidden')==='true')})"
async def s_video(b, e):
    """Q-43 (5Б), Q-44, MON-03…MON-05, стенд под ?flags=bonus:v,ads:test: видео запускает только явное согласие; на время показа звук и ввод остановлены и возвращаются после закрытия, ошибки и завершения; доступ выдаёт только подтверждение награды, два подтверждения с одним ключом — один доступ; выданный и не начатый бонус назавтра открывается без нового показа; без флага о видео ни слова"""
    g, c, first = await offered(b, e, q=VID); need(not first, 'предложение в первый активный день'); t = await g.text()
    need('Ещё 12 пар за видео' in t and 'Сыграть ещё · 12 пар' not in t, 'карточка: ' + t); o = await ords(g); pr = await prog(g); id0 = (await bon(g))['id']; need((await bon(g))['st'] == 'offered', str(await bon(g)))
    need(not (await g.ev(FREE))['ad'], 'показ начался без согласия')
    # закрытие до подтверждения: ничего не выдано, игра слышна и управляется
    await g.click('#g-card [data-act="bonus"]'); await g.until("!!document.getElementById('ad')", what='окно показа'); h = await g.ev(HELD); need(h['on'] and h['hushed'] and h['inert'], 'звук или ввод не остановлены: ' + str(h))
    await g.p.keyboard.press('h'); await g.p.keyboard.press('Escape'); await g.p.keyboard.press('Tab'); await g.p.mouse.click(20, 20); await g.wait(200); need((await g.st())['card'] == 'done' and await g.ev("document.activeElement&&!!document.activeElement.closest('#ad')"), 'клавиша дошла до игры во время показа')
    await g.click(ADB('adClose')); await g.wait(300); f = await g.ev(FREE); need(not f['ad'] and not f['on'] and not f['hushed'] and not f['inert'], 'после закрытия игра не восстановлена: ' + str(f))
    b1 = await bon(g); need(b1['st'] == 'offered' and b1['keys'] == [] and await g.ls('tiles-bonus-game') is None and (await g.st())['card'] == 'done', 'закрытие выдало доступ: ' + str(b1)); need('не досмотрено' in await g.ev("document.getElementById('live').textContent"), 'нет сообщения о закрытии')
    need(await g.ev(HASB), 'после закрытия предложение пропало')
    # ошибка плеера
    await g.click('#g-card [data-act="bonus"]'); await g.until("!!document.getElementById('ad')", what='окно показа 2'); await g.click(ADB('adFail')); await g.wait(300); f = await g.ev(FREE)
    need(not f['ad'] and not f['on'] and not f['hushed'] and not f['inert'] and (await bon(g))['st'] == 'offered', 'после ошибки: ' + str(f)); need('не открылось' in await g.ev("document.getElementById('live').textContent"), 'нет сообщения об ошибке')
    # основной путь остаётся: «К раскладу» плеер не вызывает
    need('К раскладу' in await g.text() or 'Продолжить' in await g.text(), 'нет выхода в главу: ' + await g.text())
    # досмотрено: доступ и партия
    await g.click('#g-card [data-act="bonus"]'); await g.until("!!document.getElementById('ad')", what='окно показа 3'); await g.click(ADB('adDone')); await g.until("__tiles.mode()==='day'&&!__tiles.card()&&__tiles.cur().bn===1", what='бонус после видео'); await g.wait(500)
    f = await g.ev(FREE); need(not f['ad'] and not f['on'] and not f['hushed'] and not f['inert'], 'после завершения: ' + str(f)); b2 = await bon(g); need(b2['st'] == 'started' and b2['src'] == 'video' and b2['id'] == id0 and len(b2['keys']) == 1, str(b2))
    ev = await logs(g); cnt = lambda k: len([x for x in ev if x['e'] == k and (k != 'reward_granted' or "'bonus'" in str(x))]); need((cnt('ad_request'), cnt('ad_open'), cnt('ad_close'), cnt('ad_error'), cnt('reward_granted')) == (3, 3, 2, 1, 1), 'события показа: ' + str([cnt(k) for k in ('ad_request', 'ad_open', 'ad_close', 'ad_error', 'reward_granted')]))
    need([x for x in ev if x['e'] == 'bonus_offer'][0].get('source') == 'video' and [x for x in ev if x['e'] == 'bonus_start'][0].get('source') == 'video', 'источник в событиях не video')
    # начатый бонус: перезагрузка и повторный вход не требуют видео; победа не меняет раму и очки
    await real_move(g); await g.reload(); need((await g.st())['mode'] == 'day' and await g.ev('__tiles.cur().bn===1') and not (await g.ev(FREE))['ad'], 'начатый бонус после перезагрузки')
    await g.ev("__tiles.play(PURE.solve(__tiles.state(),200000).moves)"); await g.until("__tiles.card()==='done'", what='победа в бонусе'); need(await ords(g) == o and (await prog(g))['pts'] == pr['pts'], 'бонус изменил раму или очки'); need((await bon(g))['st'] == 'done', str(await bon(g))); await c.close()
    # два подтверждения с одним ключом — один доступ
    g, c, _ = await offered(b, e, q=VID.replace('ads:test', 'ads:twice')); await g.click('#g-card [data-act="bonus"]'); await g.until("!!document.getElementById('ad')", what='окно показа'); await g.click(ADB('adDone')); await g.until("__tiles.cur().bn===1&&!__tiles.card()", what='бонус'); b3 = await bon(g)
    ev = await logs(g); need(len(b3['keys']) == 1 and len([x for x in ev if x['e'] == 'reward_granted' and "'bonus'" in str(x)]) == 1 and len([x for x in ev if x['e'] == 'bonus_start']) == 1, 'двойное подтверждение: ' + str(b3)); await c.close()
    # доступ выдан, игра закрыта до старта: назавтра бонус открывается без показа, даже когда поставщика уже нет
    D = "new Date().toJSON().slice(0,10)"; has = "{...(" + (BEST % 6) + "),'tiles-bonus':{v:1,days:['2026-01-01','2026-01-02'],id:'pabc',shown:" + D + ",st:'granted',src:'video',date:'',n:0,keys:['kx'],halt:0,clear:''}}"
    g, c = await opened(b, e, q='?level=6', ls=has); await next_day(g); await order_card(g); need(await g.ev(HASB), 'выданный за видео бонус пропал назавтра'); await g.wait(600)
    await g.click('#g-card [data-act="bonus"]'); await g.until("__tiles.cur().bn===1&&!__tiles.card()", what='бонус без нового показа'); need(not await g.ev("!!document.getElementById('ad')") and (await bon(g))['src'] == 'video', 'потребовался новый показ'); await c.close()
    # без поставщика, без выключателя и без варианта предложения нет и слова «видео» игрок не видит
    for q in ('?level=6', '?level=6&flags=bonus:v,offers:on', '?level=6&flags=bonus:v,offers:on,ads:none', '?level=6&flags=bonus:v,ads:test', '?level=6&flags=offers:on,ads:test'):
        g, c, first = await offered(b, e, q=q); t = await g.text(); need(not first and not await g.ev(HASB) and 'видео' not in t.lower(), f'{q}: {t}')
        await g.act('exit'); await g.wait(600); await g.click('#g-frame [data-act="menu"]') if await g.ev("!!document.querySelector('#g-frame [data-act=menu]')") else None; await g.wait(300)
        need('видео' not in (await g.ev('document.body.innerText')).lower(), f'{q}: слово «видео» на экране'); await c.close()
async def s_q47(b, e):
    """Q-47, MON-09: выключатели читаются из offers.json; файл включает предложение без обновления игры, мусор и отсутствие файла — выключено; выключение прячет новые предложения, а выданный и начатый бонус остаются; испорченная запись останавливает предложения до отметки разбора"""
    async def ctx(body, status=200):
        c = await b.new_context(viewport={'width': 375, 'height': 812})
        async def h(r): await r.fulfill(status=status, content_type='application/json', body=body)
        await c.route('**/offers.json*', h); return c
    on = '{"v":1,"offers":{"bonus":true,"video":false},"clear":""}'
    g, c, first = await offered(b, e, q='?level=6&flags=bonus:b', ctx=await ctx(on)); need(not first and await g.ev(HASB), 'файл выключателей не включил предложение'); await c.close()
    for body, st in (('{"v":1,"offers":{"bonus":false}}', 200), ('не json', 200), ('', 404), ('{"v":2,"offers":{"bonus":true}}', 200), ('{"v":1,"offers":{"bonus":"yes"}}', 200)):
        g, c, _ = await offered(b, e, q='?level=6&flags=bonus:b', ctx=await ctx(body, st)); need(not await g.ev(HASB), 'предложение при файле: ' + (body or '404')); await c.close()
    # выключено, а доступ уже выдан: расклад открывается с карточки заказа
    D = "new Date().toJSON().slice(0,10)"; has = "{...(" + (BEST % 6) + "),'tiles-bonus':{v:1,days:['2026-01-01','2026-01-02'],id:'pabc',shown:" + D + ",st:'granted',src:'free',date:'',n:0,keys:['pabc'],halt:0,clear:''}}"
    g, c = await opened(b, e, q='?level=6', ls=has, ctx=await ctx('{"v":1,"offers":{"bonus":false}}')); await order_card(g); need(await g.ev(HASB), 'выданный бонус спрятан выключателем'); await g.wait(600)   # карточка ещё выезжает: нажатие попало бы в соседнюю кнопку
    await g.click('#g-card [data-act="bonus"]'); await g.until("__tiles.cur().bn===1&&!__tiles.card()", what='бонус при выключенном предложении'); need((await bon(g))['st'] == 'started', str(await bon(g))); await c.close()
    # показанное, но не принятое предложение после выключения пропадает
    off = "{...(" + (BEST % 6) + "),'tiles-bonus':{v:1,days:['2026-01-01','2026-01-02'],id:'pabc',shown:" + D + ",st:'offered',src:'',date:'',n:0,keys:[],halt:0,clear:''}}"
    g, c = await opened(b, e, q='?level=6&flags=bonus:b', ls=off, ctx=await ctx('{"v":1,"offers":{"bonus":false}}')); await order_go(g); await order_win(g); need(not await g.ev(HASB), 'непринятое предложение осталось после выключения'); await c.close()
    # испорченная запись: предложений нет, пока в файле не появится отметка разбора
    g, c, _ = await offered(b, e, q='?level=6&flags=bonus:b', ls="{...(" + (BEST % 6) + "),'tiles-bonus':'{испорчено'}", ctx=await ctx(on)); need(not await g.ev(HASB) and (await bon(g))['halt'] == 1, 'испорченная запись не остановила предложения: ' + str(await bon(g))); await c.close()
    g, c, _ = await offered(b, e, q='?level=6&flags=bonus:b', ls="{...(" + (BEST % 6) + "),'tiles-bonus':'{испорчено'}", ctx=await ctx('{"v":1,"offers":{"bonus":true},"clear":"r1"}')); bo = await bon(g); need(await g.ev(HASB) and bo['halt'] == 0 and bo['clear'] == 'r1', 'отметка разбора не сняла остановку: ' + str(bo)); await c.close()
async def s_limwide(b, e):
    """4А, замечание к шагу: в боковой рамке строка о запасе стоит на месте «Перемешать» и сама уходит через 8 секунд — кнопка с числом запаса снова видна и нажимается; в вертикальной рамке строка кнопок не закрывает и остаётся до хода"""
    SH = "(()=>{const b=document.querySelector('#g-frame [data-act=\"shuffle\"]'),r=b.getBoundingClientRect(),h=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2),a=h&&h.closest('[data-act]');return !!r.width&&!!a&&a.dataset.act==='shuffle'})()"
    for fl in ('returns:b', 'klass:b'):
        g, c = await opened(b, e, 844, 390, q='?level=7&flags=' + fl, ls=BEST % 7); await g.wait(700); s = await g.st(); need(s['tip'] and s['tip']['k'] == 'lim', f'{fl}: нет строки о запасе: {s["tip"]}')
        await g.wait(8600); s = await g.st(); need(not s['tip'], f'{fl}: строка о запасе не ушла сама: {s["tip"]}'); need(await g.ev(SH), f'{fl}: «Перемешать» закрыта после ухода строки'); await c.close()
    g, c = await opened(b, e, 375, 812, q='?level=7&flags=returns:b', ls=BEST % 7); await g.wait(700); need(await g.ev(SH), 'в вертикальной рамке строка о запасе закрыла «Перемешать»')
    await g.wait(8600); s = await g.st(); need(s['tip'] and s['tip']['k'] == 'lim', 'в вертикальной рамке строка о запасе ушла сама'); await c.close()
async def s_pathmore(b, e):
    """Итоговая приёмка, наблюдение: «Уровни» показывают текущий расклад и пять следующих — под неполным рядом главы сказано, какие номера ещё появятся; у полностью показанной главы строки нет"""
    for lang, want in (('ru', 'Расклады №8–10 покажутся, когда вы подойдёте ближе'), ('en', 'Deals No. 8–10 show up as you get closer')):
        g, c = await opened(b, e, 360, 640, q='?level=2&lang=' + lang, ls=BEST % 2); await g.ev("__tiles.act('path');0"); await g.until("__tiles.scr()==='path'", what='«Уровни»'); await g.wait(300)
        r = await g.ev("(()=>{const s=document.querySelector('#scr .sec');return {n:s.querySelectorAll('.way li').length,t:(s.querySelector('.dim-t')||{}).textContent||'',w:s.querySelector('.dim-t')?s.querySelector('.dim-t').getBoundingClientRect().right:0}})()")
        need(r['n'] == 7 and r['t'] == want and r['w'] <= 360, f'{lang}: строка о следующих раскладах главы: {r}'); await c.close()
    g, c = await opened(b, e, 360, 640, q='?level=6', ls=BEST % 6); await g.ev("__tiles.act('path');0"); await g.until("__tiles.scr()==='path'", what='«Уровни»'); await g.wait(300)
    r = await g.ev("(()=>{const s=document.querySelector('#scr .sec');return {n:s.querySelectorAll('.way li').length,t:!!s.querySelector('.dim-t')}})()"); need(r == {'n': 10, 't': False}, 'глава показана целиком, а строка осталась: ' + str(r)); await c.close()
async def s_screens5(b, e):
    """UI-15, MON-01, MON-02: экраны бонусного расклада в пяти окнах на двух языках — победа в заказе с предложением, поле бонусного расклада, карточка заказа с «Продолжить», победа в бонусном раскладе: ничего не обрезано и не налезает, кнопки не меньше 44, главное действие на месте"""
    EDGE = "(()=>{const o=[];for(const e of document.querySelectorAll('.tile .t-face,.tile rect.t-side,#g-frame rect.slot,#g-frame .btn')){const r=e.getBoundingClientRect();if(r.left<-.5||r.top<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5)o.push(e.getAttribute('class'))}return o})()"
    async def one(w, h, lang):
        bad = []; at = f'{w}×{h} {lang}'
        async def look(g, k, main=None):
            r = await g.p.evaluate(OVER) + await g.p.evaluate(FIT, main); bad.extend(f'{at} {k}: {x}' for x in r[:3])
        g, c, _ = await offered(b, e, q=BON + '&lang=' + lang, w=w, h=h); need(await g.ev(HASB), f'{at}: нет предложения'); await g.wait(500); await look(g, 'победа с предложением', '#g-card [data-act="exit"]')
        t = await g.text(); need(('Сыграть ещё · 12 пар' if lang == 'ru' else 'Play one more · 12 pairs') in t, f'{at}: подпись предложения: {t}')
        await g.act('bonus'); await g.until("__tiles.mode()==='day'&&!__tiles.card()&&__tiles.cur().bn===1", what=at + ': бонусный расклад'); await g.wait(700); await look(g, 'поле бонусного расклада'); f = await g.ev(EDGE); need(not f, f'{at}: поле бонусного расклада за краем: {f[:3]}')
        need(('Ещё один расклад' if lang == 'ru' else 'One more deal') in await g.text('#g-frame') or ('Ещё расклад' if lang == 'ru' else 'One more') in await g.text('#g-frame'), f'{at}: в шапке нет названия бонусного расклада: ' + (await g.text('#g-frame'))[:80])
        await real_move(g); await g.act('exit'); await g.wait(700); await order_card(g); await g.wait(500); need(await g.ev(HASB), f'{at}: на карточке заказа нет «Продолжить»'); await look(g, 'карточка заказа с продолжением')
        await g.act('bonus'); await g.until("__tiles.mode()==='day'&&!__tiles.card()&&__tiles.cur().bn===1", what=at + ': продолжение'); await g.wait(500)
        await g.ev("__tiles.play(PURE.solve(__tiles.state(),200000).moves)"); await g.until("__tiles.card()==='done'", what=at + ': победа в бонусном раскладе'); await g.wait(600); await look(g, 'победа в бонусном раскладе', '#g-card [data-act="exit"]')
        t = await g.text(); need(('Расклад сложен' if lang == 'ru' else 'Deal cleared') in t, f'{at}: карточка победы бонуса: {t}'); await c.close()
        return bad
    bad = []
    for l in ('ru', 'en'): bad += sum(await asyncio.gather(*[one(w, h, l) for w, h in FIVE]), [])
    need(not bad, '; '.join(bad[:8]))
async def s_themes34(b, e):
    """CH-07…CH-09: главы 3 и 4 идут в своих палитрах; повтор расклада другой главы — в теме его главы; «Яркие плитки» дают плиткам базовые краски при столе главы, снятие возвращает тему; в настройках «Как в главе» и открытые темы, выбор переживает перезагрузку и действует в кампании и в повторе"""
    V = "(()=>{const s=getComputedStyle(document.documentElement);return [s.getPropertyValue('--t-face').trim().toUpperCase(),s.getPropertyValue('--g-bg').trim().toUpperCase(),document.documentElement.dataset.theme,document.documentElement.dataset.tiles||'']})()"
    for n, th, face, bg in ((30, 'khokhloma', '#F8E3A1', '#1B1411'), (45, 'gorodets', '#FBEBC0', '#5A3A16')):
        g, c = await opened(b, e, 360, 640, q=f'?level={n}', ls=BEST % n); await g.wait(400); v = await g.ev(V); need(v == [face, bg, th, ''], f'№{n}: палитра главы: {v}')
        f = await g.p.evaluate(OVER); need(not f, f'№{n} {th}: {f[:3]}'); await c.close()
    g, c = await opened(b, e, 360, 640, q='?level=45', ls=BEST % 45); await g.wait(400)
    await g.ev("__tiles.act('settings');0"); await g.until("__tiles.scr()==='settings'", what='настройки'); await g.wait(300); t = await g.ev("document.getElementById('scr').textContent"); need('Тема: как в главе' in t, 'в настройках нет «Как в главе»: ' + t[:300])
    await g.tap('bright'); await g.wait(300); v = await g.ev(V); need(v == ['#FCF6E8', '#5A3A16', 'gorodets', 'pech'], f'«Яркие плитки» в «Городце»: {v}'); await g.tap('bright'); await g.wait(300); need(await g.ev(V) == ['#FBEBC0', '#5A3A16', 'gorodets', ''], 'снятие «Ярких плиток» не вернуло тему')
    seen = []
    for _ in range(5): await g.tap('theme'); await g.wait(250); seen.append((await prog(g))['theme'])
    need(seen == ['pech', 'gzhel', 'khokhloma', 'gorodets', 'auto'], 'перебор тем в настройках: ' + str(seen))
    for _ in range(3): await g.tap('theme'); await g.wait(250)
    need((await prog(g))['theme'] == 'khokhloma' and (await g.ev(V))[2] == 'khokhloma', 'выбранная тема не применена'); await g.reload(); need((await g.ev(V))[2] == 'khokhloma', 'выбор темы не пережил перезагрузку')
    # повтор расклада №12 («Гжель»): выбор игрока действует и там; «Как в главе» возвращает тему его главы
    await g.ev("__tiles.act('path');0"); await g.until("__tiles.scr()==='path'", what='«Уровни»'); await g.wait(450); await g.p.click('#scr [data-n="12"]'); await g.until("__tiles.mode()==='again'", what='повтор №12'); await g.wait(400); need((await g.ev(V))[2] == 'khokhloma', 'в повторе выбор игрока не действует')
    await g.ev("__tiles.act('settings');0"); await g.until("__tiles.scr()==='settings'", what='настройки'); await g.wait(300)
    for _ in range(2): await g.tap('theme'); await g.wait(250)
    need((await prog(g))['theme'] == 'auto' and (await g.ev(V))[2] == 'gzhel', '«Как в главе» в повторе №12 не дало «Гжель»: ' + str(await g.ev(V))); await c.close()
RK16 = "{'tiles-learn':{first:1,idle:1,other:1,top:1,side:1,level:11,askMore:1,askShuffle:1,hardSeen:3,hardOne:2,hardTwo:2,series:1,selfPick:'x',back:1},'tiles-progress':{v:3,hard:{10:'2026-12-20'},best:Object.fromEntries(Array.from({length:11},(x,i)=>[i+1,{p:400+i,s:3,t:60+i,d:'2026-12-20',h:0,a:i==5?3:1}])),pts:0,days:0,day:null,marks:{first:'2026-12-01'},fresh:0,last:{},next:12,tries:Object.fromEntries(Array.from({length:11},(x,i)=>[i+1,1]))}}"
async def s_rk16(b, e):
    """RK-16 (только 4В): в рекордах виден номер попытки первой обычной победы; знак «С первой попытки» выдаётся на десятом номере подряд; без флага klass:b ни столбца, ни знака; экран наград с пятым столбцом помещается в 320"""
    SIGNS = "[document.querySelectorAll('#scr .signs .sg').length,[...document.querySelectorAll('#scr .rec th')].map(x=>x.textContent),[...document.querySelectorAll('#scr .rec tbody tr')].map(r=>[...r.cells].map(c=>c.textContent.trim()).pop())]"
    FIT = "(()=>{const d=document.querySelector('#scr details');d.open=true;const t=document.querySelector('#scr .rec'),r=t.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+.5&&[...t.querySelectorAll('th,td')].every(c=>c.scrollWidth<=c.clientWidth+1)})()"
    # №3–5 и №7–11 с первой попытки, №6 с третьей: ряд перед №12 — пять; после №12, …, №16 — десять
    for lang, name, col in (('ru', 'С первой попытки', 'Попытка'), ('en', 'First try', 'Attempt')):
        g, c = await opened(b, e, 320, 568, q=f'?level=12&flags=klass:b&lang={lang}', ls=RK16)
        await g.ev("__tiles.openScreen('awards');0"); await g.wait(500); n, th, last = await g.ev(SIGNS)
        need(n == 15 and th[-1] == col and last[:6] == ['1', '1', '1', '1', '1', '3'] and len(last) == 11, f'{lang}: награды в 4В до победы: {n} {th} {last}'); need(await g.ev(FIT), f'{lang}: таблица рекордов не помещается в 320'); need(name in await g.ev("document.getElementById('scr').textContent"), f'{lang}: знака нет в списке')
        bad = await g.p.evaluate(OVER); need(not bad, f'{lang}: награды 320: {bad[:3]}'); await g.ev("__tiles.closeScreen();0"); await g.wait(300)
        for k in range(12, 16):
            await whole(g); p = await prog(g); need(p['best'][str(k)].get('a') == 1 and 'try1' not in p['marks'], f'{lang}: №{k}: {p["best"][str(k)]} {p["marks"]}'); await g.act('next'); await g.until(f"__tiles.state().lvl==={k + 1}||__tiles.cur().lvl==={k + 1}", what=f'№{k + 1}'); await g.wait(500)
            if await g.ev('__tiles.card()'): await g.ev("__tiles.closeCard&&__tiles.closeCard();0"); await g.wait(300)
        await whole(g); p = await prog(g); t = await g.text(); need(p['marks'].get('try1') and p['best']['16'].get('a') == 1 and p['fresh'] == 1, f'{lang}: знак не выдан на десятом номере: {p["marks"]}'); need(name in t, f'{lang}: карточка победы не называет знак: {t}')
        await c.close()
    # вторая попытка: «Заново» перед победой — в рекорде 2, ряд оборван
    g, c = await opened(b, e, q='?level=12&flags=klass:b', ls=RK16); await g.act('menu'); await g.act('restart'); await g.wait(800)
    if await g.ev('__tiles.card()'): await g.act('restart'); await g.wait(400)
    await whole(g); p = await prog(g); need(p['best']['12'].get('a') == 2, 'после «Заново» попытка не вторая: ' + str(p['best']['12'])); await g.ev("__tiles.openScreen('awards');0"); await g.wait(500); n, th, last = await g.ev(SIGNS); need(last[-1] == '2', 'в рекордах не вторая попытка: ' + str(last)); await c.close()
    # без 4В: попытка пишется, но её не видно; знака нет ни в списке, ни в выдаче
    g, c = await opened(b, e, q='?level=16', ls=RK16.replace('length:11', 'length:15').replace('next:12', 'next:16').replace('level:11', 'level:15'))
    await g.ev("__tiles.openScreen('awards');0"); await g.wait(500); n, th, last = await g.ev(SIGNS); t = await g.ev("document.getElementById('scr').textContent")
    need(n == 14 and 'Попытка' not in th and 'С первой попытки' not in t and '12' in t, f'без флага экран наград изменился: {n} {th}'); await g.ev("__tiles.closeScreen();0"); await g.wait(300)
    await whole(g); p = await prog(g); need('try1' not in p['marks'] and p['best']['16'].get('a') == 1, 'без 4В: ' + str(p['marks']) + str(p['best']['16'])); need('С первой попытки' not in await g.text(), 'без 4В знак назван на карточке'); await c.close()
# ---------- S10a: смена экрана завесу не повторяет ----------
# Состояние экрана записывается в каждом кадре (requestAnimationFrame идёт перед отрисовкой кадра): scr — какой экран открыт, hid — экран скрыт
# (видно поле), veil — непрозрачность завесы .scr::before (1 — голый фон вместо содержимого), kids — есть ли у экрана содержимое
FRAMES = """()=>{const S=document.getElementById('scr');window.__fb=[];const t0=performance.now(),f=()=>{__fb.push({scr:__tiles.scr(),hid:S.hidden,veil:+getComputedStyle(S,'::before').opacity,kids:S.children.length,op:+getComputedStyle(S).opacity});if(performance.now()-t0<900)requestAnimationFrame(f)};requestAnimationFrame(f)}"""
async def s_scrback(b, e):
    """S10a: возврат на «Дом» из «Уровней», «Наград» и «Настроек» (кнопка «Назад» и Esc) идёт без кадра с голым фоном и без кадра с полем: завеса не запускается заново; при открытии «Дома» с поля первый кадр — уже экран под завесой, а не поле"""
    for w, h in ((375, 812), (812, 375), (1280, 720)):
        g, c = await opened(b, e, w, h, ls=BEST % 6, home=True); need(await g.scr() == 'home', f'{w}×{h}: игрока не встретила мастерская'); await g.wait(600)
        for how in ('back', 'esc'):
            for k in ('path', 'awards', 'settings'):
                await g.ev("document.querySelector('#scr .home-nav [data-scr=%s]').click();0" % k); await g.until("__tiles.scr()==='%s'" % k, what='экран ' + k); await g.wait(500)
                need(await g.ev("+getComputedStyle(document.getElementById('scr'),'::before').opacity") < .05, f'{w}×{h}: переход «Дом» → «{k}» повторил завесу')
                await g.ev(FRAMES); await g.wait(60)
                if how == 'esc': await g.p.keyboard.press('Escape')
                else: await g.click('#scr .scr-b')
                await g.wait(1000); fr = await g.ev('window.__fb'); i0 = next((i for i, f in enumerate(fr) if f['scr'] != k), None)
                need(i0 is not None and fr[-1]['scr'] == 'home' and len(fr) > 20, f'{w}×{h} {how} из «{k}»: на «Дом» не вернулись: {fr[-1] if fr else fr}')
                bad = [f for f in fr if f['hid'] or not f['kids'] or f['op'] < 1 or f['scr'] is None]; need(not bad, f'{w}×{h} {how} из «{k}»: кадр с полем: {bad[:2]}')
                bare = [f for f in fr if f['veil'] > .05]; need(not bare, f'{w}×{h} {how} из «{k}»: кадр с голым фоном (завеса {bare[0]["veil"] if bare else 0}), кадров {len(bare)}')
        # с поля: первый кадр «Дома» закрывает поле целиком (экран непрозрачен), содержимое проявляется из-под завесы
        await g.ev("__tiles.closeScreen(true);0"); await g.wait(400); need(await g.scr() is None, f'{w}×{h}: с «Дома» не ушли на поле')
        await g.ev(FRAMES); await g.wait(60); await g.ev("__tiles.act('home');0"); await g.wait(1000); fr = await g.ev('window.__fb'); on = [f for f in fr if f['scr'] == 'home']
        need(on and not [f for f in on if f['hid'] or not f['kids'] or f['op'] < 1], f'{w}×{h}: «Дом» с поля: кадр с полем {on[:1]}'); need(on[0]['veil'] > .8 and on[-1]['veil'] < .05, f'{w}×{h}: «Дом» с поля открылся без завесы: {on[0]} … {on[-1]}')
        await c.close()
# ---------- S10a: награда «Идеальный расклад» ----------
PF_PLAY = "(()=>{const l=PURE.solve(__tiles.state(),200000).moves;if(l.some(m=>m.t!=='pair'))return false;__tiles.play(l);return true})()"   # победа одними парами: ни полки, ни помощи
PF_LS = lambda n, pf, marks="{}": "(()=>{const best={};for(let i=1;i<%d;i++)best[i]={p:400+i,s:3,t:60+i,d:'2026-12-20',h:1,v:4,nr:1,a:1,...(%s.includes(i)?{pf:1}:{})};return {'tiles-learn':{first:1,idle:1,other:1,top:1,side:1,level:9,askMore:1,askShuffle:1,hardSeen:3,hardOne:2,hardTwo:2,series:1},'tiles-progress':{v:3,hard:{},best,pts:0,days:0,day:null,marks:%s,fresh:0,last:{},next:%d,tries:{}}}})()" % (n, json.dumps(pf), marks, n)
async def pf_card(g):
    await g.until("__tiles.card()==='done'", what='карточка победы'); await g.wait(2200)
    if await g.ev("!!document.querySelector('#g-card [data-act=details]')"): await g.click('#g-card [data-act="details"]'); await g.wait(400)
    return await g.ev("[...document.querySelectorAll('#g-card text')].map(e=>e.textContent)")
async def s_perfect(b, e):
    """S10a: идеальная победа на №3 — отметка на номере, знак в «Уровнях» и в таблице раскладов, строка на карточке, достижение, событие; после перезагрузки карточка та же; №1 не считается; оба языка, 320×568"""
    for lang, line, mark, low in (('ru', 'Идеальный расклад', 'Достижение «Идеальный расклад»', 'идеальный расклад'), ('en', 'Perfect deal', 'Achievement “Perfect deal”', 'perfect deal')):
        # №1: победа одними парами отметки не даёт
        g, c = await opened(b, e, 320, 568, q=f'?lang={lang}'); need(await g.ev(PF_PLAY), f'{lang}: №1 не решается одними парами'); t = await pf_card(g); p = await prog(g)
        need('pf' not in p['best']['1'] and 'ideal' not in p['marks'] and line not in t, f'{lang}: учебный №1 засчитан: {p["best"]["1"]} {t}'); await c.close()
        g, c = await opened(b, e, 320, 568, q=f'?level=3&lang={lang}', ls=LEARNT); need(await g.ev(PF_PLAY), f'{lang}: №3 не решается одними парами'); t = await pf_card(g); p = await prog(g)
        need(p['best']['3'].get('pf') == 1 and p['best']['3']['s'] == 3 and 'ideal' in p['marks'] and 'ideal10' not in p['marks'], f'{lang}: отметка и знак: {p["best"]["3"]} {p["marks"]}')
        need(line in t and mark in t and t.index(line) < t.index(mark), f'{lang}: карточка идеальной победы: {t}'); need(not await g.p.evaluate(OVER), f'{lang}: карточка 320×568: ' + str(await g.p.evaluate(OVER)))
        await g.wait(1700); w = [x for x in json.loads(await g.ls('tiles-log')) if x['e'] == 'board_win']; need(len(w) == 1 and w[0].get('perfect') is True, f'{lang}: событие победы: {w}')
        need([x['kind'] for x in json.loads(await g.ls('tiles-log')) if x['e'] == 'reward_granted'].count('mark:ideal') == 1, f'{lang}: событие о знаке')
        await g.reload(); await g.until("__tiles.card()==='done'", what='карточка после перезагрузки'); await g.wait(600)
        if await g.ev("!!document.querySelector('#g-card [data-act=details]')"): await g.click('#g-card [data-act="details"]'); await g.wait(400)
        need(line in await g.text(), f'{lang}: после перезагрузки строки нет: ' + await g.text())
        # «Уровни»: знак в плитке расклада, подпись для читалок; у №1 и №2 знака нет
        await g.ev("__tiles.openScreen('path');0"); await g.wait(500); v = await g.ev("[...document.querySelectorAll('#scr .nd.done')].map(x=>[x.dataset.n,!!x.querySelector('.nd-t .pf'),x.getAttribute('aria-label')])")
        need([x[:2] for x in v] == [['1', False], ['2', False], ['3', True]] and low in v[2][2] and low not in v[0][2], f'{lang}: знаки в «Уровнях»: {v}')
        r = await g.ev("(()=>{const n=document.querySelector('#scr .nd[data-n=\"3\"]'),m=n.querySelector('.pf').getBoundingClientRect(),o=n.getBoundingClientRect(),k=n.querySelector('.nd-t').firstChild,q=document.createRange();q.selectNode(k);const d=q.getBoundingClientRect();return [m.width,m.left-d.right,o.right-m.right,m.top-o.top]})()")
        need(r[0] >= 14 and r[1] >= 4 and r[2] >= 3 and r[3] >= 3, f'{lang}: знак в плитке расклада стоит не на месте: {r}')
        # «Награды»: достижение получено, в таблице раскладов знак у №3 с подписью
        await g.ev("__tiles.openScreen('awards');0"); await g.wait(500); a = await g.ev("[...document.querySelectorAll('#scr .signs .sg')].map(x=>[x.querySelector('b').textContent,!x.querySelector('.med.off'),x.querySelector('em').textContent])")
        need([x[:2] for x in a if x[0] == line] == [[line, True]], f'{lang}: достижение в «Наградах»: {a}')
        await g.ev("document.querySelector('#scr details').open=true;0"); rows = await g.ev("[...document.querySelectorAll('#scr .rec tbody tr')].map(r=>[r.cells[0].textContent,!!r.cells[1].querySelector('.pf'),r.cells[1].querySelector('.sr').textContent,r.cells[1].getBoundingClientRect().height])")
        need([x[:2] for x in rows] == [['1', False], ['2', False], ['3', True]] and low in rows[2][2] and low not in rows[0][2] and abs(rows[2][3] - rows[0][3]) < 3, f'{lang}: таблица раскладов (знак не должен уходить на вторую строку): {rows}'); need(await g.p.evaluate(FIT, '#scr .rec'), f'{lang}: таблица раскладов шире экрана')
        await c.close()
async def s_perfectgoal(b, e):
    """S10a: три звезды с полкой — отметки нет, на карточке одна строка цели «Для идеального расклада — без полки»; с открытым третьим местом — «без третьего места»; подсказка даёт цель о звезде, а не об идеале; номер, где идеал уже есть, цели об идеале не показывает; прежний рекорд без отметки её не получает"""
    for lang, shelf, slot, line in (('ru', 'Для идеального расклада — без полки', 'Для идеального расклада — без третьего места', 'Идеальный расклад'), ('en', 'For a perfect deal: no shelf', 'For a perfect deal: no extra slot', 'Perfect deal')):
        g, c = await opened(b, e, 320, 568, q=f'?level=4&lang={lang}', ls=PF_LS(4, [])); p0 = await prog(g); need('pf' not in p0['best']['3'], 'прежний рекорд получил отметку при чтении')
        await g.ev("(()=>{const m=PURE.solve(__tiles.state(),200000).moves[0];__tiles.play([{t:'shelf',a:m.a}])})()"); await g.wait(500); await g.ev("__tiles.play(PURE.solve(__tiles.state(),200000).moves);0"); t = await pf_card(g); p = await prog(g); j = ' '.join(t)
        need(p['best']['4']['s'] == 3 and 'pf' not in p['best']['4'] and 'ideal' not in p['marks'], f'{lang}: победа с полкой: {p["best"]["4"]} {p["marks"]}'); need(shelf in j and line not in [x for x in t if x == line], f'{lang}: строка цели: {t}')
        need(not await g.p.evaluate(OVER), f'{lang}: карточка 320×568: ' + str(await g.p.evaluate(OVER)))
        await g.ev("__tiles.openScreen('path');0"); await g.wait(400); need(await g.ev("!document.querySelector('#scr .pf')"), f'{lang}: знак в «Уровнях» без идеальной победы'); await c.close()
        # третье место без полки
        g, c = await opened(b, e, 390, 844, q=f'?level=5&lang={lang}', ls=PF_LS(5, [])); await g.ev("__tiles.act('moreDo');0"); await g.wait(500); need((await g.st())['cap'] == 3, 'третье место не открылось'); need(await g.ev(PF_PLAY), '№5 не решается одними парами'); t = await pf_card(g); p = await prog(g)
        need(p['best']['5']['s'] == 3 and 'pf' not in p['best']['5'] and slot in ' '.join(t), f'{lang}: победа с третьим местом: {p["best"]["5"]} {t}'); await c.close()
        # подсказка: звёзд меньше трёх — цель о звезде
        g, c = await opened(b, e, 390, 844, q=f'?level=5&lang={lang}', ls=PF_LS(5, [])); await g.ev("__tiles.act('hint');0"); await g.wait(400); await g.ev(PF_PLAY); t = ' '.join(await pf_card(g))
        need(shelf not in t and slot not in t and line not in t, f'{lang}: победа с подсказкой говорит об идеале: {t}'); await c.close()
        # повтор номера, где идеал уже есть: победа с полкой цели об идеале не показывает и отметку не снимает
        g, c = await opened(b, e, 390, 844, q=f'?lang={lang}', ls=PF_LS(6, [3, 4]), home=True); await g.ev("__tiles.closeScreen(true);0"); await g.wait(300); await g.ev("__tiles.openScreen('path');0"); await g.wait(400)
        need(await g.ev("[...document.querySelectorAll('#scr .nd.done')].filter(x=>x.querySelector('.pf')).map(x=>x.dataset.n).join()") == '3,4', f'{lang}: знаки прежних идеальных побед'); await g.click('#scr .nd[data-n="3"]'); await g.until("__tiles.mode()==='again'", what='повтор №3'); await g.wait(500)
        await g.ev("(()=>{const m=PURE.solve(__tiles.state(),200000).moves[0];__tiles.play([{t:'shelf',a:m.a}])})()"); await g.wait(500); await g.ev("__tiles.play(PURE.solve(__tiles.state(),200000).moves);0"); t = ' '.join(await pf_card(g)); p = await prog(g)
        need(p['best']['3'].get('pf') == 1 and shelf not in t, f'{lang}: повтор с полкой на идеальном номере: {p["best"]["3"]} {t}'); await c.close()
async def s_perfect10(b, e):
    """S10a: десятая идеальная победа даёт «Десять идеальных» — один раз; в «Наградах» до неё виден счёт «9 из 10»; заказ дня идеальной отметки, строки и знаков не даёт"""
    g, c = await opened(b, e, 390, 844, q='?level=9', ls=PF_LS(14, [3, 4, 5, 6, 7, 8, 10, 11, 12], "{ideal:'2026-12-20'}")); await g.ev("__tiles.openScreen('awards');0"); await g.wait(400)
    a = await g.ev("[...document.querySelectorAll('#scr .signs .sg')].map(x=>[x.querySelector('b').textContent,!x.querySelector('.med.off'),x.querySelector('em').textContent])"); need(['Десять идеальных', False, '9 из 10'] in a, 'счёт до знака: ' + str(a)); await g.ev("__tiles.closeScreen(true);0"); await g.wait(300)
    need((await g.st())['lvl'] == 9 and await g.ev(PF_PLAY), '№9 не решается одними парами'); t = ' '.join(await pf_card(g)); p = await prog(g)
    need(p['best']['9'].get('pf') == 1 and p['marks'].get('ideal10') and 'Десять идеальных' in t and 'Идеальный расклад' in t, f'десятая идеальная: {p["best"]["9"]} {p["marks"]} {t}')
    # ещё одна идеальная победа: знак второй раз не выдаётся, строка на карточке есть
    await g.act('repeat'); await g.wait(900); need(await g.ev(PF_PLAY), 'повтор №9 не решается одними парами'); await g.wait(400); t = ' '.join(await pf_card(g)); need('Десять идеальных' not in t and 'Идеальный расклад' in t, 'повтор идеальной победы: ' + t)
    await g.wait(1700); need([x['kind'] for x in json.loads(await g.ls('tiles-log') or '[]') if x['e'] == 'reward_granted'].count('mark:ideal10') == 1, 'событие о знаке «Десять идеальных» не одно'); await c.close()
    # заказ дня: победа одними парами ничего идеального не даёт
    g, c = await opened(b, e, 390, 844, q='?level=6', ls=PF_LS(6, [])); await order_go(g); m0 = (await prog(g))['marks']
    if await g.ev(PF_PLAY):
        await g.until("__tiles.card()==='done'", what='победа заказа'); await g.wait(2200); t = await g.text(); p = await prog(g)
        need('Идеальный расклад' not in t and 'идеального' not in t and 'ideal' not in p['marks'] and not [n for n, r in p['best'].items() if 'pf' in r], f'заказ дня дал идеальную отметку: {t} {p["marks"]}')
    await c.close()
# ---------- ТЗ 3.2, §7–8: рейтинг (TM-01…11, SV-03, ST-06; Q-13, Q-14, Q-15, Q-48) ----------
# У каждого сценария свой локальный сервер рейтинга (tools/receiver/local.mjs, база в памяти, служебный адрес /_test): сценарии идут одновременно и
# друг другу не мешают. Сценарий сам поднимает сервер на свободном порту и гасит его
import socket, urllib.request, urllib.parse
class Rate:
    async def __aenter__(s):
        k = socket.socket(); k.bind(('127.0.0.1', 0)); s.port = k.getsockname()[1]; k.close()
        s.url = f'http://127.0.0.1:{s.port}/'; s.q = 'rate=' + urllib.parse.quote(s.url, safe='')
        s.proc = await asyncio.create_subprocess_exec('node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'receiver', 'local.mjs'), str(s.port), stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
        try: await asyncio.wait_for(s.proc.stdout.readline(), 20)
        except Exception: raise Fail('локальный сервер рейтинга не поднялся')
        return s
    async def __aexit__(s, *a):
        try: s.proc.terminate(); await s.proc.wait()
        except Exception: pass
    async def call(s, path, body=None):
        def go():
            r = urllib.request.Request(s.url + path, data=json.dumps(body).encode() if body is not None else None, headers={'content-type': 'text/plain', 'origin': BASE.rstrip('/')}, method='POST' if body is not None else 'GET')
            try:
                with urllib.request.urlopen(r, timeout=10) as f: return json.loads(f.read().decode())
            except urllib.error.HTTPError as x: return {'code': x.code, **json.loads(x.read().decode() or '{}')}
        return await asyncio.to_thread(go)
    async def test(s, **o): return await s.call('_test', o)
    async def board(s, d, u): return await s.call(f'?do=board&d={d}&u={u}')
RV = "(()=>{const o=JSON.parse(localStorage.getItem('tiles-rate')||'{}'),id=__tiles.cur().id;return JSON.stringify({q:(o.q||[]).length,v:(o.v||{})[id]||null,day:o.day||null,open:o.open||'',at:(o.at||{})[id]||null})})()"
async def rv(g): return json.loads(await g.ev(RV))
async def rate_started(g):
    await g.until("(()=>{const o=JSON.parse(localStorage.getItem('tiles-rate')||'{}');return !!(o.at||{})[__tiles.cur().id]})()", 8000, 'сервер не подтвердил старт заказа')
async def rate_win(g, ms=9000):
    # игра шла ms по своим часам: сдвиг часов страницы попадает во время партии с ходами. Ходы идут через 520 мс игрового времени:
    # поле, разобранное за миллисекунды, сервер не принимает (не быстрее 0,5 с на пару от первого до последнего хода)
    await g.ev("(()=>{const l=PURE.solve(__tiles.state(),200000).moves,step=520,add=v=>{window.name=String(+(window.name||0)+v)};add(Math.max(0,%d-step*(l.length-1)));l.forEach((m,i)=>{if(i)add(step);__tiles.play([m])})})()" % ms); await g.until("__tiles.card()==='done'", what='карточка победы'); await g.wait(200)
async def verdict(g, ms=10000):
    await g.until("(()=>{const o=JSON.parse(localStorage.getItem('tiles-rate')||'{}');return !!(o.v||{})[__tiles.cur().id]})()", ms, 'ответ сервера рейтинга'); await g.wait(200); return (await rv(g))['v']
async def card_says(g, text, ms=8000):
    await g.until("[...document.querySelectorAll('#g-card text')].some(t=>t.textContent.includes(%s))" % json.dumps(text), ms, 'на карточке нет «' + text + '»: ' + await g.text()); return await g.text()
async def rate_clock(R, g, ms, mark=None):
    # часы сервера сдвигаются вперёд — так сценарий изображает долгую партию или паузу. Игра шлёт своё время от старта до победы (wall), поэтому
    # её отметка старта сдвигается на столько же (mark — на другое число): иначе сервер счёл бы результат дошедшим с опозданием
    await R.test(clock=ms)
    await g.ev("(()=>{const o=JSON.parse(localStorage.getItem('tiles-rate')||'{}'),a=(o.at||{})[__tiles.cur().id];if(a&&a.t){a.t-=%d;localStorage.setItem('tiles-rate',JSON.stringify(o))}})()" % (ms if mark is None else mark))
async def rate_order(g):
    await order_go(g); await rate_started(g)
async def s_rateoff(b, e):
    """TM-08: адрес рейтинга пуст — ни одного запроса, ни журнала партии, ни новых кнопок и строк: заказ, победа, мастерская, «Что хранит игра» и «Имя игрока» как прежде"""
    c = await b.new_context(viewport={'width': 375, 'height': 812}); sent = []; files = []; c.on('request', lambda r: (files.append(r.url), sent.append(r.url) if r.resource_type in ('fetch', 'xhr', 'ping', 'beacon') else None))
    g, _ = await opened(b, e, q='?level=6', ls=BEST % 6, ctx=c); need(await g.ev("__tiles.cur().lg===undefined"), 'журнал партии ведётся без рейтинга')
    await order_card(g); t = await g.text(); need('таблиц' not in t.lower() and await g.ev("!document.querySelector('#g-card [data-act=rank]')"), 'карточка заказа изменилась: ' + t)
    await g.act('orderGo'); await g.until("__tiles.mode()==='day'", what='партия заказа'); await g.wait(500); need(not (await g.st())['tip'] or (await g.st())['tip'].get('k') != 'rate', 'строка о времени таблицы без рейтинга')
    need('"lg"' not in (await g.ev("localStorage.getItem('tiles-day')||''")), 'журнал в сохранении без рейтинга'); await rate_win(g); t = await g.text()
    need('таблиц' not in t.lower() and 'рекорд' not in t.lower() and 'Проверяем' not in t and await g.ev("!document.querySelector('#g-card [data-act=rank]')"), 'карточка победы заказа изменилась: ' + t)
    await g.click('#g-card [data-act="home"]'); await g.until("__tiles.scr()==='home'", what='мастерская'); need(await g.ev("document.querySelectorAll('#scr .home-nav button').length") == 5 and await g.ev("!document.querySelector('#scr [data-scr=rank]')"), 'кнопки мастерской изменились')
    await g.ev("__tiles.openScreen('data');0"); await g.wait(200); t = await g.ev("document.getElementById('scr').textContent"); need('аблица дня' not in t, '«Что хранит игра» говорит о таблице')
    await g.ev("__tiles.openScreen('name');0"); await g.wait(200); t = await g.ev("document.getElementById('scr').textContent"); need('только на этом устройстве' in t, '«Имя игрока»: ' + t[:200])
    await g.wait(1800); need(await g.ls('tiles-rate') is None and not [u for u in sent if 'do=' in u], 'без адреса рейтинга есть запись или запросы: ' + str(sent)[:300])
    need(not [u for u in files if 'rate.js' in u] and await g.ev("!window.tilesRate&&!document.querySelector('script[src*=rate]')"), 'без адреса рейтинга запрошен файл рейтинга: ' + str([u for u in files if 'rate' in u])[:200]); await c.close()
async def s_ratefile(b, e):
    """S10a: клиент рейтинга — отдельный файл. С адресом рейтинга он запрашивается один раз; пока файл грузится, игра идёт как без рейтинга и без ошибок: заказ, начатый и выигранный до загрузки, остаётся личным рекордом (запроса нет), победа в кампании до загрузки уходит на проверку после неё; файл не загрузился — новая попытка, когда связь вернулась"""
    async with Rate() as R:
        c = await b.new_context(viewport={'width': 375, 'height': 812}); files = []; posts = []; gate = asyncio.Event(); fail = [False]
        c.on('request', lambda r: files.append(r.url) if 'rate.js' in r.url else posts.append(r.url) if 'do=' in r.url and r.method == 'POST' else None)
        async def hold(route):
            if fail[0]: await route.abort(); return
            await gate.wait(); await route.continue_()
        await c.route('**/rate.js*', hold)
        # заказ дня: начат и выигран, пока файл ещё грузится
        g, _ = await opened(b, e, q='?level=6&' + R.q, ls=BEST % 6, ctx=c, until='domcontentloaded'); need(len(files) == 1 and await g.ev("!window.tilesRate"), 'файл рейтинга не запрошен или уже загружен: ' + str(files))
        need(await g.ev("JSON.stringify(__tiles.cur().lg)") == '[]', 'журнал партии не заведён до загрузки файла')
        await order_card(g); t = await g.text(); need('таблиц' not in t.lower(), 'карточка заказа говорит о таблице до загрузки файла: ' + t)
        await g.act('orderGo'); await g.until("__tiles.mode()==='day'", what='партия заказа'); await g.wait(400); await rate_win(g); t = await g.text(); day = await g.ev('__tiles.cur().id')
        need('рекорд' not in t.lower() and 'Проверяем' not in t and await g.ls('tiles-rate') is None, 'до загрузки файла карточка или запись рейтинга: ' + t)
        gate.set(); await g.until("!!window.tilesRate", 8000, 'файл рейтинга не загрузился'); await card_says(g, 'Только личный рекорд')
        v = (await rv(g))['v']; need(v == {'s': 'personal', 'r': 'nostart'} and not posts, 'заказ без подтверждённого старта: ' + str(v) + ' ' + str(posts)); need(len(files) == 1, 'файл рейтинга запрошен не один раз: ' + str(files))
        # победа в кампании до загрузки файла: уходит на проверку, когда файл загружен
        gate.clear(); await g.p.goto(BASE + '?level=6&' + R.q, wait_until='domcontentloaded'); await g.wait(600)
        if await g.scr(): await g.tap('play'); await g.wait(300)
        need(await g.ev("!window.tilesRate&&__tiles.mode()!=='day'"), 'после перезагрузки файл уже загружен'); await rate_win(g, 20000); t = await g.text()
        need('Проверяем' not in t and not posts, 'победа кампании до загрузки файла: ' + t + str(posts)); gate.set()
        v = await verdict(g); need(v and v['s'] == 'accepted' and len([u for u in posts if 'do=result' in u]) == 1, 'победа до загрузки файла не принята после неё: ' + str(v) + ' ' + str(posts))
        # файл не загрузился: игра идёт без рейтинга; связь вернулась — файл запрошен снова
        fail[0] = True; n = len(files); await g.p.goto(BASE + '?level=7&' + R.q, wait_until='domcontentloaded'); await g.wait(800)
        if await g.scr(): await g.tap('play'); await g.wait(300)
        need(len(files) == n + 1 and await g.ev("!window.tilesRate&&!document.querySelector('script[src*=rate]')"), 'неудачная загрузка файла: ' + str(files[n:]))
        fail[0] = False; await g.ev("dispatchEvent(new Event('online'));0"); await g.until("!!window.tilesRate", 8000, 'после возврата связи файл не загрузился'); need(len(files) == n + 2, 'повторный запрос файла: ' + str(files[n:])); await c.close()
async def s_ratelog(b, e):
    """SV-03, SV-04: партия с подсказкой, отменой, третьим местом и перемешиванием даёт журнал, который сервер принимает; журнал переживает перезагрузку и поворот; тот же журнал без отмены и с чужим счётом сервер отклоняет"""
    async with Rate() as R:
        c = await b.new_context(viewport={'width': 375, 'height': 812}); bodies = []; c.on('request', lambda r: bodies.append(r.post_data) if 'do=result' in r.url and r.method == 'POST' else None)
        g, _ = await opened(b, e, q='?level=8&' + R.q, ls=BEST % 8, ctx=c); need(await g.ev("JSON.stringify(__tiles.cur().lg)") == '[]', 'журнал новой партии не пуст')
        m = await g.ev('PURE.solve(__tiles.state(),20000).moves.find(m=>m.t==="pair")'); await g.pair(m['a'], m['b']); await g.wait(700)
        await g.ev("__tiles.act('hint');0"); await g.wait(300); await g.ev("__tiles.act('undo');0"); await g.wait(600)
        await g.ev("__tiles.act('moreDo');0"); await g.wait(500); need((await g.st())['cap'] == 3, 'третье место не открылось')
        await g.ev("__tiles.act('shuffleDo');0"); await g.wait(900)
        if await g.ev('__tiles.card()'): await g.ev("__tiles.closeCard();0"); await g.wait(300)
        kinds = await g.ev("__tiles.cur().lg.map(a=>a[0]).join('')"); need(kinds.startswith('phuc') and kinds[4:] in ('f', ''), 'журнал действий: ' + kinds)
        lg = await g.ev("JSON.stringify(__tiles.cur().lg)"); await g.reload(); need(await g.ev("JSON.stringify(__tiles.cur().lg)") == lg, 'журнал не пережил перезагрузку')
        await g.p.set_viewport_size({'width': 812, 'height': 375}); await g.wait(500); need(await g.ev("JSON.stringify(__tiles.cur().lg)") == lg, 'журнал не пережил поворот'); await g.p.set_viewport_size({'width': 375, 'height': 812}); await g.wait(400)
        await g.ev("window.name='20000';0"); await g.solve(); await g.won(); v = await verdict(g); need(v and v['s'] == 'accepted', 'сервер не принял честную партию: ' + str(v) + ' ' + str(bodies)[:400])
        need(len(bodies) == 1, f'запросов с результатом {len(bodies)}'); body = json.loads(bodies[0]); need(body['mode'] == 'level' and body['n'] == 8 and 'u' in [a[0] for a in body['log']] and 'h' in [a[0] for a in body['log']], 'тело результата: ' + bodies[0][:300])
        # подделки на том же журнале: отмена спрятана; счёт приписан
        r = await R.call('?do=result', {**body, 'u': 'p' + 'a' * 16, 'attempt': 'x1', 'log': [a for a in body['log'] if a[0] != 'u']}); need(r.get('status') == 'rejected', 'скрытая отмена принята: ' + str(r))
        r = await R.call('?do=result', {**body, 'u': 'p' + 'b' * 16, 'attempt': 'x2', 'score': body['score'] + 10}); need(r.get('status') == 'rejected' and r.get('reason') == 'score', 'приписанный счёт принят: ' + str(r))
        r = await R.call('?do=result', {**body, 'u': 'p' + 'c' * 16, 'attempt': 'x3'}); need(r.get('status') == 'accepted', 'тот же журнал от другого игрока не принят: ' + str(r)); await c.close()
async def s_rateorder(b, e):
    """Q-14, TM-03, TM-10, TM-11: до старта сказано, как идёт время; первая победа получает место, карточка различает «проверяем» и место; вторая, более быстрая, места не меняет, награда одна; место попадает в текст «Поделиться»"""
    async with Rate() as R:
        g, c = await opened(b, e, q='?level=6&' + R.q, ls=BEST % 6, init="navigator.share=o=>{window.__shared=o;return Promise.resolve()};"); d = await g.ev('__tiles.utcDay()'); uid = await g.ls('tiles-uid')
        await R.test(seedDay={'d': d, 'count': 30, 'from': 90000, 'step': 1000})
        await order_card(g); t = await g.text(); need('Время в таблице идёт и на паузе' in t and 'первая победа' in t, 'карточка заказа не говорит о зачёте: ' + t)
        await g.act('orderGo'); await g.until("__tiles.mode()==='day'", what='партия заказа'); await g.wait(500); tip = (await g.st())['tip']; need(tip and tip.get('text') == 'Время в таблице идёт и на паузе.', 'нет строки о времени над полем: ' + str(tip))
        await rate_started(g); await rate_clock(R, g, 10000); await rate_win(g, 9000); v = await verdict(g); need(v and v['s'] == 'accepted' and v.get('p') == 1 and v.get('t') == 31, 'первая победа: ' + str(v))
        await card_says(g, 'Место в таблице дня: 1 из 31'); o1 = await ords(g); need(o1['n'] == 1, 'награда: ' + str(o1))
        bd = await R.board(d, uid); t1 = [r for r in bd['top'] if r.get('me')][0]['time']
        await g.click('#g-card [data-act="rank"]'); await g.until("__tiles.scr()==='rank'", what='таблица дня'); await g.until("document.querySelectorAll('#scr .day-t tbody tr').length===20&&!!document.querySelector('#scr .day-t tr.mine')", what='строки таблицы со своей строкой'); t = await g.ev("document.getElementById('scr').textContent")
        need('Участников: 31' in t and '(вы)' in await g.tx('#scr .day-t tbody tr.mine') and 'Игрок ' in t and await g.ev("document.querySelectorAll('#scr .day-t tr.apart').length") == 0, 'таблица: ' + t[:300])
        await g.tap('close'); await g.wait(300); need(await g.scr() is None and await g.ev('__tiles.card()') == 'done', 'из таблицы не вернулись на карточку победы')
        # вторая победа быстрее: личный результат лучше, место прежнее, участок рамы один
        await g.act('orderRe'); await g.wait(700); await rate_started(g); await rate_clock(R, g, 8000); await rate_win(g, 7000); v = await verdict(g); need(v and v['s'] == 'personal' and v.get('r') == 'repeat' and v.get('p') == 1, 'вторая победа: ' + str(v))
        await card_says(g, 'Место по первой победе дня: 1 из 31'); o2 = await ords(g); need(o2['n'] == 1 and o2['best'][d] >= o1['best'][d], f'награда и рекорд после второй победы: {o1} → {o2}')
        bd = await R.board(d, uid); need(bd['total'] == 31 and [r for r in bd['top'] if r.get('me')][0]['time'] == t1, 'вторая победа изменила строку таблицы')
        await g.ev("__tiles.closeCard();0"); await g.wait(300); await order_card(g); await g.click('#g-card [data-act="rank"]'); await g.until("__tiles.scr()==='rank'", what='таблица с карточки заказа'); await g.tap('close'); await g.wait(300); need(await g.scr() is None and await g.ev('__tiles.card()') == 'order', 'из таблицы не вернулись на карточку заказа'); await g.act('share'); await g.wait(300); sh = await g.ev("window.__shared&&window.__shared.text"); need(sh and 'Моё место сегодня: 1 из 31' in sh, 'текст «Поделиться»: ' + str(sh)); await c.close()
async def s_rateq13(b, e):
    """Q-13, TM-02: при 29 чужих результатах строки о других игроках нет и нет слов о нехватке участников; при 30 — настоящий процент"""
    async with Rate() as R:
        c = await b.new_context(viewport={'width': 375, 'height': 812}); bodies = []; c.on('request', lambda r: bodies.append(r.post_data) if 'do=result' in r.url and r.method == 'POST' else None)
        g, _ = await opened(b, e, q='?level=7&' + R.q, ls=BEST % 7, ctx=c); await rate_win(g, 20000); await g.won(); v = await verdict(g); need(v and v['s'] == 'accepted' and 'f' not in v, 'первая победа уровня: ' + str(v))
        q = json.loads(bodies[0]); key = {k: q[k] for k in ('n', 'deal', 'form', 'rules', 'map')}
        for count, want in ((29, False), (30, True)):
            await R.test(seedLevel={**key, 'count': count, 'from': 5000, 'step': 1000}); await g.act('repeat'); await g.until("__tiles.mode()==='again'&&!__tiles.card()", what='повтор расклада'); await g.wait(500)
            await rate_win(g, 20000); await g.won(); v = await verdict(g); t = await g.text(); need(v and v['s'] == 'accepted', f'{count} чужих: {v}')
            if want: need(0 < v.get('f', -1) < 100, f'30 чужих: процент {v}'); await card_says(g, f"Быстрее {v['f']}% игроков")
            else: await g.wait(2000); t = await g.text(); need('f' not in v and 'Быстрее' not in t and 'не хватает' not in t.lower() and 'участник' not in t.lower(), f'29 чужих: {v} на карточке: {t}')
        await c.close()
async def s_rateq15(b, e):
    """Q-15: приписанный счёт, спрятанная отмена и неизвестная версия правил в таблицу не попадают; у игрока «Только личный рекорд», награда заказа остаётся"""
    async with Rate() as R:
        def bad_score(q): q['score'] += 10
        def bad_log(q): q['log'] = [a for a in q['log'] if a[0] != 'u']
        def bad_ver(q): q['pv'] = 'r9g9m9o9a9'
        for name, fn, why in (('счёт', bad_score, 'score'), ('отмена', bad_log, 'log'), ('версия', bad_ver, 'version')):
            c = await b.new_context(viewport={'width': 375, 'height': 812})
            async def forge(route, request, fn=fn): q = json.loads(route.request.post_data); fn(q); await route.continue_(post_data=json.dumps(q))
            await c.route(re.compile(r'do=result'), forge)
            g, _ = await opened(b, e, q='?level=6&' + R.q, ls=BEST % 6, ctx=c); d = await g.ev('__tiles.utcDay()'); uid = await g.ls('tiles-uid'); await R.test(seedDay={'d': d, 'count': 30})
            await rate_order(g)
            if name == 'отмена': m = await g.ev('PURE.solve(__tiles.state(),20000).moves.find(m=>m.t==="pair")'); await g.ev(f"__tiles.play([{json.dumps(m)}]);0"); await g.wait(200); await g.ev("__tiles.act('undo');0"); await g.wait(500)
            await rate_clock(R, g, 10000); await rate_win(g, 9000); v = await verdict(g); need(v and v['s'] == 'rejected' and v.get('r') == why, f'{name}: подделка не отклонена по своей причине: {v}')
            t = await card_says(g, 'Только личный рекорд'); need('Место' not in t, f'{name}: карточка: {t}'); o = await ords(g); need(o['n'] == 1 and d in o['best'], f'{name}: отказ отнял награду: {o}')
            bd = await R.board(d, uid); need(bd.get('open') and bd['total'] == 30 and not bd.get('me') and not [r for r in bd['top'] if r.get('me')], f'{name}: в таблице есть строка: {str(bd)[:200]}'); await c.close()
async def s_rateq48(b, e):
    """Q-48, TM-04, TM-06: равные результаты делят место, пауза входит во время таблицы, своя строка ниже двадцатой стоит отдельно; финиш после срока даёт только личный рекорд"""
    async with Rate() as R:
        g, c = await opened(b, e, q='?level=6&' + R.q, ls=BEST % 6); d = await g.ev('__tiles.utcDay()'); uid = await g.ls('tiles-uid'); await R.test(seedDay={'d': d, 'count': 30, 'from': 90000, 'step': 0})
        await rate_order(g); await rate_clock(R, g, 120000); await rate_win(g, 9000); v = await verdict(g); need(v and v['s'] == 'accepted' and v.get('p') == 31 and v.get('t') == 31, 'победа после паузы: ' + str(v))
        t = await card_says(g, 'Место в таблице дня: 31 из 31'); need('0:09' in t, 'карточка: ' + t)
        await g.click('#g-card [data-act="rank"]'); await g.until("__tiles.scr()==='rank'&&document.querySelectorAll('#scr .day-t tbody tr').length===21", what='таблица с отдельной строкой')
        rows = await g.ev("[...document.querySelectorAll('#scr .day-t tbody tr')].map(r=>[...r.children].map(c=>c.textContent))"); need(all(r[0] == '1' and r[2] == '1:30' for r in rows[:20]), 'равные результаты не делят место: ' + str(rows[:3]))
        me = rows[20]; need(me[0] == '31' and '(вы)' in me[1] and me[2] in ('2:00', '2:01', '2:02', '2:03') and await g.ev("document.querySelector('#scr .day-t tbody tr:last-child').className") == 'mine apart', 'своя строка: ' + str(me)); await c.close()
        # поздний финиш: заказ начат вовремя, а закончен после 02:00 UTC следующего дня
        g, c = await opened(b, e, q='?level=6&' + R.q, ls=BEST % 6); await rate_order(g); await rate_clock(R, g, 50 * 3600 * 1000); await rate_win(g, 9000); v = await verdict(g)
        need(v and v['s'] == 'personal' and v.get('r') == 'late', 'поздний финиш: ' + str(v)); await card_says(g, 'Только личный рекорд'); need((await ords(g))['n'] == 1, 'поздний финиш отнял награду'); await c.close()
async def s_rateoffline(b, e):
    """TM-09, SV-05: без связи победа остаётся личным рекордом и ждёт в очереди; очередь переживает перезагрузку; ответ 429 откладывает повтор; после возврата связи результат доставлен один раз"""
    async with Rate() as R:
        c = await b.new_context(viewport={'width': 375, 'height': 812}); st = {'mode': 'down', 'sent': 0, 'limited': 0}
        async def net(route):
            if st['mode'] == 'down': return await route.abort()
            if st['mode'] == 'limit' and not st['limited']: st['limited'] += 1; return await route.fulfill(status=429, headers={'retry-after': '2', 'access-control-allow-origin': '*', 'access-control-expose-headers': 'retry-after'}, body='{}')
            st['sent'] += 1; await route.continue_()
        g, _ = await opened(b, e, q='?level=6&' + R.q, ls=BEST % 6, ctx=c); d = await g.ev('__tiles.utcDay()'); uid = await g.ls('tiles-uid'); await R.test(seedDay={'d': d, 'count': 30})
        await rate_order(g); await c.route(re.compile(r'do=result'), net); await rate_clock(R, g, 10000, 18000); await rate_win(g, 9000)
        await g.until("[...document.querySelectorAll('#g-card text')].some(t=>t.textContent.includes('Нет связи'))", 8000, 'карточка не сказала, что связи нет'); need((await rv(g))['q'] == 1 and (await ords(g))['n'] == 1, 'без связи: очередь и награда')
        await g.reload(); await g.until("__tiles.card()==='done'", what='карточка победы после перезагрузки'); need((await rv(g))['q'] == 1, 'очередь не пережила перезагрузку')
        st['mode'] = 'limit'; t0 = time.time(); await g.ev("window.dispatchEvent(new Event('online'));0"); await poll(lambda: st['limited'] == 1, 6000); need(st['limited'] == 1, 'запрос после возврата связи не ушёл')
        await g.wait(2500); need(st['sent'] == 0 and (await rv(g))['q'] == 1, 'после 429 повтор ушёл раньше срока'); v = await verdict(g, 15000); need(v and v['s'] == 'accepted' and v.get('p') == 1 and time.time() - t0 >= 4.5, f'после 429: {v}, прошло {time.time() - t0:.1f} с')
        await card_says(g, 'Место в таблице дня: 1 из 31')
        await g.reload(); await g.wait(2500); bd = await R.board(d, uid); need(st['sent'] == 1 and bd['total'] == 31 and (await rv(g))['q'] == 0, f"доставлено {st['sent']} раз, в таблице {bd.get('total')}"); await c.close()
async def s_ratedelay(b, e):
    """TM-09, §8: победа без связи, сервер вернулся через 10 минут — результат не в таблице и места за день не занял, игроку сказано сыграть ещё раз; следующая победа получает место"""
    async with Rate() as R:
        c = await b.new_context(viewport={'width': 375, 'height': 812}); st = {'down': True}
        async def net(route):
            if st['down']: return await route.abort()
            await route.continue_()
        g, _ = await opened(b, e, q='?level=6&' + R.q, ls=BEST % 6, ctx=c); d = await g.ev('__tiles.utcDay()'); uid = await g.ls('tiles-uid'); await R.test(seedDay={'d': d, 'count': 30, 'from': 90000, 'step': 1000})
        await rate_order(g); await c.route(re.compile(r'do=result'), net); await rate_clock(R, g, 10000); await rate_win(g, 9000)
        await card_says(g, 'Нет связи'); need((await rv(g))['q'] == 1 and (await ords(g))['n'] == 1, 'без связи: очередь и награда')
        # связь вернулась через 10 минут: часы сервера ушли вперёд, отметка старта у игры прежняя
        await R.test(clock=600000); st['down'] = False; await g.ev("window.dispatchEvent(new Event('online'));0"); v = await verdict(g, 15000)
        need(v and v['s'] == 'personal' and v.get('r') == 'delay' and not v.get('p'), 'опоздавший результат: ' + str(v))
        t = ' '.join((await card_says(g, 'Из-за связи')).split()); need('результат не попал в таблицу' in t and 'остался личный рекорд' in t and 'Сыграйте заказ ещё раз' in t and 'Место' not in t, 'карточка: ' + t)
        bd = await R.board(d, uid); need(bd.get('open') and bd['total'] == 30 and not bd.get('me') and not [r for r in bd['top'] if r.get('me')], 'опоздавший попал в таблицу: ' + str(bd)[:200]); need((await rv(g))['q'] == 0 and (await ords(g))['n'] == 1, 'очередь или награда после опоздания')
        # заказ сыгран ещё раз, результат доставлен сразу: место по этой победе, награда прежняя
        await g.act('orderRe'); await g.wait(700); await rate_started(g); await rate_clock(R, g, 10000); await rate_win(g, 9000); v = await verdict(g)
        need(v and v['s'] == 'accepted' and v.get('p') == 1 and v.get('t') == 31, 'победа после опоздавшей: ' + str(v)); await card_says(g, 'Место в таблице дня: 1 из 31'); need((await ords(g))['n'] == 1, 'вторая награда за день')
        # английский текст того же состояния
        need('Play the order again' in await g.ev("PURE.TXT.en.rateLate"), 'английская строка')
        # место за день уже есть: повтор заказа, победа без связи, связь через 10 минут — карточка называет место, а не зовёт сыграть ещё раз
        await g.act('orderRe'); await g.wait(700); await rate_started(g); await rate_clock(R, g, 10000); st['down'] = True; await rate_win(g, 9000); await card_says(g, 'Нет связи')
        await R.test(clock=600000); st['down'] = False; await g.ev("window.dispatchEvent(new Event('online'));0"); v = await verdict(g, 15000)
        need(v and v['s'] == 'personal' and v.get('r') == 'repeat' and v.get('p') == 1 and v.get('t') == 31, 'опоздавший повтор при занятом месте: ' + str(v))
        t = ' '.join((await card_says(g, 'Место по первой победе дня: 1 из 31')).split()); need('Сыграйте заказ ещё раз' not in t and 'Из-за связи' not in t, 'карточка зовёт переиграть: ' + t)
        bd = await R.board(d, uid); need(bd['total'] == 31 and [r for r in bd['top'] if r.get('me')][0]['place'] == 1, 'место изменилось: ' + str(bd)[:200]); await c.close()
async def s_quiet(b, e):
    """Тестовый браузер без звука: звук в игре включён и играет по обычной ветке, но выход идёт через глухой узел (tools/quiet.py); настройка «Звук» не тронута"""
    need(getattr(b, 'quiet', False), 'браузер запущен не через tools/quiet.py'); g, c = await opened(b, e, 390, 844, q='?level=8', ls=LEARNT)
    need(await g.ev("!!window.__quiet&&__quiet.routed===0"), 'глухой узел не поставлен до кода игры'); need(await g.ls('tiles-sound') != 'off', 'звук в игре выключен настройкой')
    await g.pair(*await g.ev('PURE.pairs(__tiles.state())[0]')); await g.wait(400); q = await g.ev("__quiet"); need(q['routed'] >= 1, f'звук игры не прошёл через глухой узел: {q}')
    k = await g.ev("(()=>{const C=window.AudioContext||window.webkitAudioContext,a=new C(),o=a.createOscillator(),n=__quiet.routed;const r=o.connect(a.destination);const ok=r===a.destination&&__quiet.routed===n+1;a.close();return ok})()")
    need(k, 'прямое подключение к выходу не перехвачено'); need(await g.ls('tiles-sound') != 'off', 'настройка «Звук» изменилась'); await c.close()
JUMP = "window.name=String(+(window.name||0)+(%d));0"
async def jump_win(g, jump):
    # победа решателем с переводом часов страницы после первого хода: первый ход на 3,5 с, дальше по 650 мс игрового времени (один шаг перевод назад съедает)
    await g.ev("(()=>{const l=PURE.solve(__tiles.state(),200000).moves,add=v=>{window.name=String(+(window.name||0)+v)};l.forEach((m,i)=>{add(i?650:3500);if(i===1)add(%d);__tiles.play([m])})})()" % jump); await g.until("__tiles.card()==='done'", what='карточка победы'); await g.wait(200)
async def s_clockjump(b, e):
    """S8f: часы устройства перевели посреди партии на две минуты назад и вперёд — время партии не убывает и не скачет больше чем на 30 с, на карточке и в рекорде оно правдоподобное"""
    g, c = await opened(b, e, 390, 844, q='?level=8', ls=LEARNT.replace('{', "{'tiles-time':'on',", 1))
    ms = lambda: g.ev('Math.round(__tiles.cur().ms||0)'); one = lambda: g.ev('PURE.pairs(__tiles.state())[0]'); clock = "document.querySelector('.clock').textContent"
    await g.ev(JUMP % 4000); await g.pair(*await one()); await g.wait(300); a = await ms(); need(3500 <= a <= 6500, f'обычный шаг: {a}')
    await g.ev(JUMP % -120000); await g.wait(1200); t = await g.ev(clock); need('-' not in t and '−' not in t and 'NaN' not in t, 'часы на поле после перевода назад: ' + t)
    await g.pair(*await one()); await g.wait(300); b1 = await ms(); need(a <= b1 <= a + 2500, f'перевод назад: было {a}, стало {b1}')
    await g.ev(JUMP % 5000); await g.pair(*await one()); await g.wait(300); b2 = await ms(); need(b1 + 4500 <= b2 <= b1 + 7500, f'после перевода назад время не идёт: {b1} → {b2}')
    await g.ev(JUMP % 120000); await g.pair(*await one()); await g.wait(300); b3 = await ms(); need(b2 + 29000 <= b3 <= b2 + 31500, f'перевод вперёд: {b2} → {b3}')
    await g.reload(); need(abs(await ms() - b3) < 3000, 'время партии после перезагрузки'); await whole(g); t = await g.text(); p = await prog(g); r = p['best']['8']
    need('-' not in t and '−' not in t and 'NaN' not in t and 30 <= r['t'] <= 90 and r['p'] > 0, f'карточка и рекорд: {t[:160]} · {r}'); await c.close()
    # заказ дня с зачётом: назад — время в запросе неотрицательное, ответ с причиной; вперёд — отказ по часам с понятной строкой; следующая победа получает место
    async with Rate() as R:
        g, c = await opened(b, e, 375, 812, q='?level=6&' + R.q, ls=BEST % 6); d = await g.ev('__tiles.utcDay()'); await R.test(seedDay={'d': d, 'count': 30, 'from': 90000, 'step': 1000})
        sent = []; c.on('request', lambda q: sent.append(json.loads(q.post_data)) if 'do=result' in q.url and q.post_data else None); codes = []; c.on('response', lambda q: codes.append(q.status) if 'do=result' in q.url else None)
        await rate_order(g); await rate_clock(R, g, 60000); await jump_win(g, -120000); v = await verdict(g)
        need(sent and sent[-1]['time'] >= 0 and sent[-1]['wall'] >= 0 and all(x[1] >= 0 for x in sent[-1]['log']) and codes[-1] == 200, f'запрос после перевода назад: time {sent[-1]["time"] if sent else None}, ответ {codes[-1:]}')
        need(v and v['s'] == 'personal' and v.get('r') == 'delay', 'перевод назад: ' + str(v)); await card_says(g, 'Сыграйте заказ ещё раз')
        await g.act('orderRe'); await g.wait(700); await rate_started(g); await rate_clock(R, g, 10000); await jump_win(g, 120000); v = await verdict(g)
        need(v and v['s'] == 'rejected' and v.get('r') == 'clock' and codes[-1] == 200, 'перевод вперёд: ' + str(v)); t = ' '.join((await card_says(g, 'Часы устройства перевели')).split()); need('Сыграйте заказ ещё раз' in t, 'карточка: ' + t)
        need('device clock changed' in await g.ev("PURE.TXT.en.rateClock"), 'английская строка')
        await g.act('orderRe'); await g.wait(700); await rate_started(g); await rate_clock(R, g, 10000); await rate_win(g, 9000); v = await verdict(g)
        need(v and v['s'] == 'accepted' and v.get('p') == 1 and v.get('t') == 31, 'победа после отказов по часам: ' + str(v)); need((await ords(g))['n'] == 1, 'награда за день не одна'); await c.close()
RANK = """()=>{const S=document.getElementById('scr'),bad=[];
 if(S.scrollWidth>S.clientWidth+1)bad.push('горизонтальная прокрутка');
 for(const e of S.querySelectorAll('button,p,h2,td,th,span')){const r=e.getBoundingClientRect(),n=(e.textContent||e.dataset.scr||'').slice(0,24);if(!r.width)continue;
  if(r.left<-.5||r.right>innerWidth+.5)bad.push('за краем: '+n);
  if(e.tagName==='BUTTON'&&(r.height<43.5||r.width<43.5))bad.push('кнопка мельче 44: '+n);
  if(e.tagName!=='BUTTON'&&parseFloat(getComputedStyle(e).fontSize)<14)bad.push('текст мельче 14: '+n);
  if(e.scrollWidth>e.clientWidth+1&&e.tagName!=='SPAN')bad.push('текст обрезан: '+n)}
 return bad}"""
async def s_rateboard(b, e):
    """TM-06, TM-07, TM-08, ST-06, приложение Д №58: «Таблица дня» открывается кнопкой мастерской и доской у двери только при открытой таблице (меньше 30 участников — входа нет); в окнах 320×568, 393×641, 844×390 и 1280×800 на обоих языках ничего не обрезано; Tab не уходит под экран; возврат не теряет ход кампании"""
    async with Rate() as R:
        for lang, words in (('ru', ('Участников: 121', '(вы)', 'Медиана времени', 'Игрок ')), ('en', ('Players: 121', '(you)', 'Median time', 'Player '))):
            g, c = await opened(b, e, q=f'?level=61&lang={lang}&' + R.q, ls=BEST % 61); d = await g.ev('__tiles.utcDay()'); await R.test(reset=True)
            m = await g.ev('PURE.solve(__tiles.state(),20000).moves.find(m=>m.t==="pair")'); await g.pair(m['a'], m['b']); await g.wait(700); left = (await g.st())['n']
            # таблица ещё не открыта этому игроку: ни кнопки, ни доски
            await g.click('#g-frame [data-act="home"]'); await g.until("__tiles.scr()==='home'", what='мастерская'); await g.wait(900); need(await g.ev("!document.querySelector('#scr [data-scr=rank]')"), lang + ': кнопка таблицы при закрытой таблице'); await R.test(seedDay={'d': d, 'count': 120, 'from': 20000, 'step': 500})
            await g.tap('order'); await g.until("__tiles.card()==='order'", what='карточка заказа'); await g.act('orderGo'); await g.until("__tiles.mode()==='day'", what='партия заказа'); await g.wait(500); await rate_started(g)
            await rate_clock(R, g, 100000); await rate_win(g, 9000); v = await verdict(g); need(v and v.get('p') == 121, lang + ': место: ' + str(v)); await g.act('exit'); await g.until("__tiles.mode()==='main'", what='кампания'); await g.wait(400)
            await g.click('#g-frame [data-act="home"]'); await g.until("__tiles.scr()==='home'", what='мастерская'); await g.wait(400); need(await g.ev("document.querySelectorAll('#scr .home-nav button').length") == 6, lang + ': кнопок мастерской не шесть')
            await g.ev("document.querySelector('#scr .ws-nav[data-v=\"1\"]').click();0"); await g.wait(600); need(await g.ev("!!document.querySelector('#scr .ws-hot[data-scr=rank]')"), lang + ': доска у двери не ведёт в таблицу')
            await g.ev("document.querySelector('#scr .ws-hot[data-scr=rank]').click();0"); await g.until("__tiles.scr()==='rank'&&document.querySelectorAll('#scr .day-t tbody tr').length===21", what='таблица дня')
            await g.until("document.getElementById('scr').textContent.includes(%s)" % json.dumps(words[2]), what=lang + ': медиана под таблицей'); t = await g.ev("document.getElementById('scr').textContent"); need(all(w in t for w in words), f'{lang}: таблица: {t[:200]} … {t[-200:]}')
            for w, h in ((320, 568), (393, 641), (844, 390), (1280, 800)):
                await g.p.set_viewport_size({'width': w, 'height': h}); await g.wait(250); r = await g.p.evaluate(RANK); need(not r, f'{lang} {w}×{h}: ' + '; '.join(r[:4]))
                need(await g.ev("document.querySelectorAll('#scr .day-t tbody tr').length") == 21, f'{lang} {w}×{h}: строки пропали')
            IN = "document.getElementById('scr').contains(document.activeElement)"
            for k in ('Tab', 'Tab', 'Tab', 'Shift+Tab'): await g.p.keyboard.press(k); need(await g.ev(IN), lang + ': фокус ушёл под таблицу')
            await g.p.keyboard.press('Escape'); await g.wait(450); need(await g.scr() == 'home', lang + ': Esc не вернул в мастерскую'); await g.p.set_viewport_size({'width': 375, 'height': 812}); await g.wait(300)
            await g.tap('play'); await g.wait(500); s = await g.st(); need(s['mode'] == 'main' and s['n'] == left, f'{lang}: ход кампании потерян: {s}'); await c.close()
# ---- Обратная связь 25.12.2026: учебные звёзды, счёт по строкам, серия в шапке, плотные экраны и карточки, переход к следующему номеру ----
ROWS = """(()=>{const t=[...document.querySelectorAll('#g-card text')].map(e=>e.textContent),num=v=>+v.replace(/[^0-9]/g,''),i=t.findIndex(x=>/^(Пары|Pairs) \\d+ × 10$/.test(x)),j=t.findIndex((x,k)=>k>i&&(x==='Счёт'||x==='Score'));
  if(i<0||j<0)return null;let sum=0;for(let k=i+1;k<j;k+=2)sum+=num(t[k]);return {sum,total:num(t[j+1]),rows:(j-i)/2,text:t.join(' | ')}})()"""
async def s_lesson3(b, e):
    """ST-02, §6.1: на №1 с отменой три звезды, и карточка говорит почему; счёт №1 раскрыт по строкам, сумма строк равна итогу — в окнах 320×568, 393×641 и 844×390; чистая победа обходится без этой строки; правило есть в «Как играть»"""
    for w, h in ((320, 568), (393, 641), (844, 390)):
        g, c = await opened(b, e, w, h); m = await g.ev('PURE.solve(__tiles.state(),20000).moves'); await g.pair(m[0]['a'], m[0]['b']); await g.wait(600); await g.act('undo'); await g.wait(600)
        need(await g.ev('PURE.moves(__tiles.state()).length') == 0, 'отмена не сработала'); await g.solve(); await g.won(True); t = await g.text()
        need(await g.ev("document.querySelectorAll('#g-card .star.on').length") == 3 and 'Учебный расклад' in t, f'{w}×{h}: на карточке №1 нет трёх звёзд или строки об учебном раскладе: {t}')
        hud = await g.ev("+document.querySelector('#g-frame .stat .pts').textContent.replace(/[^0-9]/g,'')"); await g.act('details'); await g.wait(500); r = await g.ev(ROWS)
        need(r and r['rows'] >= 2 and r['sum'] == r['total'] and r['total'] >= hud and 'Учебный расклад' in r['text'], f'{w}×{h}: счёт №1 не раскрыт по строкам или сумма не сходится (на поле {hud}): {r or await g.text()}'); await c.close()
    g, c = await opened(b, e, 393, 641); await g.solve(); await g.won(True); t = await g.text(); need('Учебный расклад' not in t, 'строка об учебном раскладе при чистой победе: ' + t)
    await g.act('next'); await g.wait(700); await g.act('menu'); await g.wait(400); await g.act('rules'); await g.wait(500); seen = ''
    for _ in range(6):
        seen += await g.text()
        if '№1 и №2' in seen or not await g.ev("!!document.querySelector('#g-card [data-act=\"pgNext\"]')"): break
        await g.click('#g-card [data-act="pgNext"]'); await g.wait(300)
    need('На №1 и №2 три звезды за любую победу' in seen and 'цвета рисунка' in seen and 'Бонусы — после победы' in seen, 'в правилах нет учебных раскладов или объяснения краски: ' + seen[-400:]); await c.close()
async def s_serhead(b, e):
    """ST-10, UI-04: серия видна в шапке и на учебном №1 (очки за неё там идут), в окнах 393×641 и 1280×800 на №1, 320×568 и 844×390 на №8 — маленькая плитка и «2 +10»; надпись целиком в окне и не доходит до кнопок шапки"""
    P2 = "(()=>{const s=__tiles.state(),v=PURE.pairs(s),F=PURE.FAMILY,f=p=>F[s.tiles[p[0]].face];for(const a of v)for(const b of PURE.pairs(PURE.pair(s,...a)))if(f(a)===f(b))return [a,b];return null})()"
    BOX = "(()=>{const g=document.querySelector('#g-frame .stat'),k=[...g.children].map(x=>x.getBoundingClientRect()),r=g.getBoundingClientRect(),B=[...document.querySelectorAll('#g-frame [data-act=home],#g-frame [data-act=menu]')].map(x=>x.getBoundingClientRect()).filter(q=>q.top<r.bottom&&q.bottom>r.top);return {t:g.textContent,right:Math.max(...k.map(q=>q.right)),left:Math.min(...k.map(q=>q.left)),btn:B.length?Math.min(...B.map(q=>q.left)):innerWidth,w:innerWidth}})()"
    for w, h, q, ls, want in ((393, 641, '', None, '2 +10'), (1280, 800, '', None, '2 +10'), (320, 568, '?level=8', LEARNT, '2 +10'), (844, 390, '?level=8', LEARNT, '2 +10')):
        g, c = await opened(b, e, w, h, q=q, ls=ls); pr = await g.ev(P2)
        for _ in range(12):
            if pr: break
            m = (await g.ev('PURE.solve(__tiles.state(),20000).moves'))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(500); pr = await g.ev(P2)
        need(pr, 'нет двух пар одной семьи'); p0 = await g.ev("+document.querySelector('#g-frame .stat .pts').textContent.replace(/[^0-9]/g,'')"); await g.pair(*pr[0]); await g.wait(500); await g.pair(*pr[1]); await g.wait(500); v = await g.ev(BOX)
        need(want in v['t'] and v['left'] >= 0 and v['right'] <= min(v['w'], v['btn']) and str(p0 + 30) in v['t'], f'{w}×{h}: серии в шапке нет или она обрезана: {v}, было {p0} очков'); await c.close()
async def s_cover(b, e):
    """Экран поверх игры закрывает её с первого кадра (кнопки поля не просвечивают при появлении), карточка вопроса плотная к 40 % появления; текст карточки на её фоне — не ниже 4,5:1"""
    LUM = "c=>{const v=c.match(/[0-9.]+/g).slice(0,3).map(x=>{x/=255;return x<=.03928?x/12.92:Math.pow((x+.055)/1.055,2.4)});return .2126*v[0]+.7152*v[1]+.0722*v[2]}"
    for w, h in ((844, 390), (1280, 800), (393, 641)):
        g, c = await opened(b, e, w, h, q='?level=8', ls=LEARNT)
        for k in ('home', 'path', 'awards', 'settings'):
            v = await g.ev("(()=>{__tiles.openScreen('%s');const s=document.getElementById('scr'),c=getComputedStyle(s),r=s.getBoundingClientRect();return {op:c.opacity,bg:c.backgroundColor,own:s.getAnimations().length,box:[r.left,r.top,r.width,r.height],w:[innerWidth,innerHeight]}})()" % k)
            need(v['op'] == '1' and v['own'] == 0 and v['box'] == [0, 0] + v['w'] and not v['bg'].startswith('rgba'), f'{w}×{h}: экран «{k}» в первом кадре не закрывает игру: {v}')
            await g.wait(2000); hit = await g.ev("[...document.querySelectorAll('#g-frame [data-act], #g-shelf rect')].map(x=>x.getBoundingClientRect()).filter(r=>r.width).every(r=>document.getElementById('scr').contains(document.elementFromPoint(Math.min(innerWidth-1,Math.max(0,r.left+r.width/2)),Math.min(innerHeight-1,Math.max(0,r.top+r.height/2)))))")
            need(hit and await g.ev("getComputedStyle(document.getElementById('scr'),'::before').opacity") == '0', f'{w}×{h}: «{k}» через 2 с не поверх кнопок игры или завеса не ушла'); await g.ev('__tiles.closeScreen(true)'); await g.wait(150)
        for a in ('shuffle', 'more'):
            await g.click(f'#g-frame [data-act="{a}"]'); await g.until(f"__tiles.card()==='ask{a.capitalize()}'", what='вопрос ' + a)
            v = await g.ev("(()=>{const c=document.querySelector('#g-card .card-g'),a=c.getAnimations().find(x=>x.animationName==='card-in');if(a){a.pause();a.currentTime=170}const L=%s,bg=getComputedStyle(document.querySelector('#g-card .card')),f=L(bg.fill),K=x=>(Math.max(L(x),f)+.05)/(Math.min(L(x),f)+.05);const o=+getComputedStyle(c).opacity;if(a)a.finish();return {o,fo:bg.fillOpacity,k:[...new Set([...document.querySelectorAll('#g-card text.card-tx, #g-card text.card-tx2')].map(x=>getComputedStyle(x).fill))].map(K)}})()" % LUM)
            need(v['o'] == 1 and v['fo'] == '1' and v['k'] and min(v['k']) >= 4.5, f'{w}×{h}: карточка «{a}» на 170-й мс полупрозрачна или текст слаб: {v}'); await g.p.keyboard.press('Escape'); await g.wait(500)
        await c.close()
async def s_nextframes(b, e):
    """Переход «победа → следующий номер» по кадрам: карточка уходит в том же кадре, в котором встаёт новое поле; кадра с прежним полем, с пустым полем без карточки или с плитками не на своих местах нет. №1 → №2, №2 → №3 и «Повторить»"""
    REC = """()=>{window.__fr=[];const t0=performance.now(),f=()=>{const T=[...document.querySelectorAll('#g-board .tile')],o=T.map(x=>+getComputedStyle(x.querySelector('.ti')||x).opacity),r=T.length?T[0].getBoundingClientRect():null;
      __fr.push({c:__tiles.card()||'',n:T.length,full:o.filter(v=>v>.99).length,lvl:__tiles.level(),head:(document.querySelector('#g-frame text')||{}).textContent||'',y:r?r.top:0,need:__tiles.state().tiles.length});if(performance.now()-t0<1400)requestAnimationFrame(f)};requestAnimationFrame(f)}"""
    g, c = await opened(b, e, 393, 641)
    for step, act in ((1, 'next'), (2, 'next'), (3, 'repeat')):
        await g.solve(); await g.won(True)
        if act == 'repeat': await g.act('details'); await g.wait(400)
        await g.wait(400); await g.ev(REC); await g.click(f'#g-card [data-act="{act}"]'); await g.wait(1600); fr = await g.ev('__fr'); need(len(fr) > 20, f'кадров мало: {len(fr)}')
        k = next((i for i, f in enumerate(fr) if not f['c']), None); need(k is not None, f'№{step}: карточка не ушла'); new = fr[k:]
        need(all(f['c'] == 'done' and f['n'] == 0 and f['lvl'] == step for f in fr[:k]), f'№{step}: под карточкой до нажатия не пустое прежнее поле: {fr[:k][-1]}')
        need(all(not f['c'] and f['n'] == f['need'] and f['n'] > 0 and f['lvl'] == (step if act == 'repeat' else step + 1) for f in new), f'№{step}: после ухода карточки есть кадр без нового поля: {[f for f in new if f["c"] or f["n"] != f["need"]][:2]}')
        need(new[0]['full'] == 0 and new[-1]['full'] == new[-1]['n'] and all(a['full'] <= z['full'] for a, z in zip(new, new[1:])) and abs(new[-1]['y'] - new[0]['y']) <= 12, f'№{step}: раздача идёт не от пустого поля к полному: {new[0]} … {new[-1]}')
        if act == 'next': need(f'№{step + 1}' in new[0]['head'], f'№{step}: шапка в первом кадре не нового номера: {new[0]}')
    await c.close()
# Цветные торцы (S10b, рисунки версии 4). EDGE сверяет каждую плитку поля с образцом художника art/edges.mjs: класс семьи, путь насечек и разрывов,
# цвет граней торца по палитре (или по «Ярким плиткам») и затемнение торца закрытой плитки; FAMX — образец семьи (плитка с толстым торцом)
EDGE_LIB = "const P=PURE,R=document.documentElement,th=R.dataset.tiles||R.dataset.theme,V=n=>P.THEMES[th][P.THEME_VARS.indexOf(n)].toLowerCase(),hex=c=>'#'+c.match(/[\\d.]+/g).slice(0,3).map(x=>Math.round(+x).toString(16).padStart(2,'0')).join(''),INK=[4,2,1,3,6,5],fill=(g,q)=>hex(getComputedStyle(g.querySelector(q)).fill),cnt=(g,q)=>((g.querySelector(q)||{getAttribute:()=>''}).getAttribute('d').match(/z/g)||[]).length,RH=[[1,0],[2,0],[0,0],[0,1],[0,2],[4,0]];"
EDGE = "(async()=>{" + EDGE_LIB + """const E=await import(new URL('art/edges.mjs',document.baseURI).href),s=__tiles.state(),bad=[];let n=0,lock=0;
 for(const g of document.querySelectorAll('#g-board g.tile,#g-shelf g.tile')){const t=s.tiles[+g.dataset.id],fam=P.FAMILY[t.face],ink=INK[fam],face=g.querySelector('.t-face'),T=+face.getAttribute('width'),H=+face.getAttribute('height');n++;
  if(!g.classList.contains('g'+ink))bad.push('класс семьи у плитки '+t.face);
  const [a,b]=E.notchPath(T,H,fam),fn=g.querySelector('.t-fn'),fg=g.querySelector('.t-fg');
  if((fn?fn.getAttribute('d'):'')!==a||(fg?fg.getAttribute('d'):'')!==b)bad.push('ритм плитки '+t.face+' при T='+T);
  if(fill(g,'.t-side2')!==V('t-ff'+ink)||fill(g,'.t-side')!==V('t-fe'+ink))bad.push('цвет торца плитки '+t.face+': '+fill(g,'.t-side2')+' вместо '+V('t-ff'+ink));
  const o=+getComputedStyle(g.querySelector('path.t-dim')).opacity,o2=+getComputedStyle(g.querySelector('rect.t-dim')).opacity,L=g.classList.contains('lock');lock+=L;
  if(L?Math.abs(o-.12)>.011||o2<.2:o>.01||o2>.01)bad.push('затемнение плитки '+t.face+': торец '+o+', лицо '+o2)}
 return {n,lock,bad:bad.slice(0,4),a4:R.classList.contains('a4'),av:__tiles.cur().av,theme:R.dataset.theme,fams:new Set(s.tiles.map(t=>P.FAMILY[t.face])).size}})()"""
EDGE_OLD = "(()=>{" + EDGE_LIB + """const t=[...document.querySelectorAll('#g-board g.tile')],L=t.filter(g=>g.classList.contains('lock'));
 return {n:t.length,a4:R.classList.contains('a4'),av:__tiles.cur().av,cuts:document.querySelectorAll('.t-fn,.t-fg').length,clay:t.every(g=>fill(g,'.t-side2')===V('t-side2')&&fill(g,'.t-side')===V('t-side')),
  dim:L.length&&L.every(g=>Math.abs(+getComputedStyle(g.querySelector('path.t-dim')).opacity-+getComputedStyle(g.querySelector('rect.t-dim')).opacity)<.011)}})()"""
FAMX = "([sel,fam])=>{" + EDGE_LIB + """const g=document.querySelector(sel);if(!g)return null;const f=fam==null?__tiles.state().fam:fam,ink=INK[f],face=g.querySelector('.t-face'),r=g.getBoundingClientRect(),c=(g.closest('#g-card')?document.querySelector('#g-card .card'):document.querySelector('svg')).getBoundingClientRect();
 return {fam:f,cls:g.classList.contains('g'+ink),cuts:[cnt(g,'.t-fn'),cnt(g,'.t-fg')],want:RH[f],low:fill(g,'.t-side2')===V('t-ff'+ink),side:fill(g,'.t-side')===V('t-fe'+ink),deep:+g.querySelector('rect.t-side').getAttribute('x')/+face.getAttribute('width'),
  inside:(()=>{const a=face.getBoundingClientRect(),b=g.querySelector('rect.t-side').getBoundingClientRect();return Math.min(a.left-c.left,a.top-c.top,c.right-b.right,c.bottom-b.bottom)})(),label:(g.closest('[aria-label]')||{getAttribute:()=>''}).getAttribute('aria-label')}}"""
async def s_edges(b, e):
    """S10b: новая партия получает рисунки версии 4 — торец каждой плитки в краске её семьи с ритмом насечек этой семьи (сверка с art/edges.mjs) во всех четырёх палитрах и с «Яркими плитками», торец закрытой плитки затемнён на 0,12; партия сборки 2b8fa6f (версия 3) открывается и доигрывается с прежним глиняным торцом, следующая — уже с цветным"""
    for n, th, w, h in ((6, 'pech', 393, 641), (12, 'gzhel', 393, 641), (30, 'khokhloma', 844, 390), (45, 'gorodets', 393, 641), (45, 'gorodets', 1280, 720)):
        g, c = await opened(b, e, w, h, q=f'?level={n}', ls=LEARNT); await g.settled(); await g.wait(700); q = await g.ev(EDGE)
        need(q['av'] == 5 and q['a4'] and q['theme'] == th and q['n'] >= 30 and q['lock'] > 10 and q['fams'] >= 5 and not q['bad'], f'№{n} {w}×{h}: торцы не по семье: ' + str(q))
        if n == 12:
            await g.ev("document.documentElement.dataset.tiles='pech'"); q = await g.ev(EDGE); need(not q['bad'], '«Яркие плитки» в «Гжели»: оттенки торца не из «Печи»: ' + str(q))
        if n == 6:   # плитка на полке и выбранная плитка: торец тот же
            a = (await g.ev('PURE.pairs(__tiles.state())[0]'))[0]; await g.shelf(a); await g.wait(500); q = await g.ev(EDGE); need(not q['bad'] and await g.ev("document.querySelectorAll('#g-shelf g.tile .t-side2').length") >= 1, 'плитка на полке: ' + str(q))
            z = (await g.ev('PURE.pairs(__tiles.state())[0]'))[0]; await g.tile(z); q = await g.ev(EDGE); need(not q['bad'] and await g.ev('__tiles.sel()') == z, 'выбранная плитка: ' + str(q))
        await c.close()
    fix = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tests', 'fixtures', 'main-2b8fa6f.json'), encoding='utf-8'))['games']
    for n in ('10', '30'):
        rec = fix[n]; ls = "{...(" + (BEST % int(n)) + "),'tiles-main':" + json.dumps(json.dumps(rec)) + "}"
        g, c = await opened(b, e, 393, 641, ls=ls); await g.until("__tiles.mode()==='main'&&__tiles.cur()&&__tiles.cur().id===" + json.dumps(rec['id']), what=f'партия №{n} сборки 2b8fa6f'); await g.settled(); await g.wait(700); q = await g.ev(EDGE_OLD)
        need(json.loads(await g.ev(FACES))[2] == rec['faces'] and await g.ev('PURE.moves(__tiles.state()).length') == 3, f'№{n}: партия сборки 2b8fa6f изменилась')
        need(q['av'] == 3 and not q['a4'] and q['cuts'] == 0 and q['clay'] and q['dim'] and q['n'] > 30, f'№{n}: у партии версии 3 новый торец: ' + str(q))
        if n == '30':
            await g.reload(); await g.settled(); q = await g.ev(EDGE_OLD); need(q['av'] == 3 and not q['a4'] and q['cuts'] == 0 and q['clay'], 'после перезапуска у партии версии 3 новый торец: ' + str(q))
            await g.solve(); await g.won(True); need(await g.ev("!document.documentElement.classList.contains('a4')&&!document.querySelector('.t-fn,.t-fg')"), 'карточка победы партии версии 3 с новым торцом')
            await g.click('#g-card [data-act="next"]'); await g.until("__tiles.level()===31&&!__tiles.card()&&__tiles.state().tiles.length>0", what='№31 после партии версии 3'); await g.settled(); await g.wait(700); q = await g.ev(EDGE)
            need(q['av'] == 5 and q['a4'] and not q['bad'], 'следующая партия после версии 3 без цветного торца: ' + str(q))
        await c.close()
async def s_edgelearn(b, e):
    """S10b: где игрок узнаёт соответствие «семья — торец»: подсказка о серии и индикатор серии в шапке показывают плитку семьи с толстым торцом её краски и ритма; в «Как играть» — статья и шесть образцов с подписями для экранного диктора, образцы целиком в карточке в окнах 393×641, 320×484 и 568×282; у партии версии 3 статьи нет"""
    g, _ = await opened(b, e, 390, 844, q='?level=8', ls=LEARNT); P2 = "(()=>{const s=__tiles.state(),v=PURE.pairs(s),F=PURE.FAMILY,f=p=>F[s.tiles[p[0]].face];for(const a of v)for(const b of PURE.pairs(PURE.pair(s,...a)))if(f(a)===f(b))return [a,b];return null})()"
    q = await g.ev(P2)
    for _ in range(20):
        if q: break
        m = (await g.ev('PURE.solve(__tiles.state(),20000).moves'))[0]; await (g.pair(m['a'], m['b']) if m['t'] == 'pair' else g.shelf(m['a'])); await g.wait(500); q = await g.ev(P2)
    need(q, 'нет двух пар одной семьи'); await g.pair(*q[0]); await g.wait(500); tip = await g.ev('__tiles.tip()'); need(tip and tip['k'] == 'series', 'подсказки о серии нет: ' + str(tip))
    ok = lambda x, deep: x and x['cls'] and x['cuts'] == x['want'] and x['low'] and x['side'] and x['deep'] > deep
    x = await g.p.evaluate(FAMX, ['#g-tip .tile', None]); need(ok(x, .25) and x['inside'] >= 0, 'подсказка о серии: образец не торец семьи: ' + str(x))
    await g.pair(*q[1]); await g.wait(600); need(await g.ev('__tiles.state().run') == 2, 'серии нет')
    x = await g.p.evaluate(FAMX, ['#g-frame .ser-t', None]); need(ok(x, .22) and x['inside'] >= 0, 'индикатор серии в шапке: не торец семьи: ' + str(x))
    await g.p.context.close()
    names = ['Сад: одна насечка', 'Лес и поле: две насечки', 'Двор и река: гладкий торец', 'Печь и стол: цвет по краям', 'Праздник: цвет в середине', 'Небо и узоры: пунктир']
    for w, h in ((393, 641), (320, 484), (568, 282)):
        g, c = await opened(b, e, w, h, q='?level=10', ls=LEARNT); await g.settled(); await g.ev("__tiles.openCard('rules')"); await g.wait(300); seen = 0
        for _ in range(8):
            k = await g.ev("document.querySelectorAll('#g-card .how-e').length")
            if k:
                seen += k; need(k == 6, f'{w}×{h}: образцов на странице {k}')
                for f in range(6):
                    x = await g.p.evaluate(FAMX, [f'#g-card .how-e[aria-label="{names[f]}"] .tile', f]); need(ok(x, .25) and x['inside'] >= 6 and x['label'] == names[f], f'{w}×{h}: образец семьи {f}: ' + str(x))
                need('Торец плитки' in await g.text() and 'накрыта' in await g.text(), f'{w}×{h}: статьи о торце нет рядом с образцами')
            if not await g.ev("!!document.querySelector('#g-card [data-act=pgNext]')"): break
            await g.click('#g-card [data-act="pgNext"]'); await g.wait(200)
        need(seen == 6, f'{w}×{h}: образцов торца в «Как играть» {seen}'); await c.close()
    fix = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tests', 'fixtures', 'main-2b8fa6f.json'), encoding='utf-8'))['games']['30']
    g, c = await opened(b, e, 393, 641, ls="{...(" + (BEST % 30) + "),'tiles-main':" + json.dumps(json.dumps(fix)) + "}"); await g.until("__tiles.cur()&&__tiles.cur().id===" + json.dumps(fix['id']), what='партия версии 3'); await g.ev("__tiles.openCard('rules')"); await g.wait(300); txt = ''
    for _ in range(8):
        txt += await g.text(); need(not await g.ev("document.querySelectorAll('#g-card .how-e').length"), 'у партии версии 3 в «Как играть» образцы торца')
        if not await g.ev("!!document.querySelector('#g-card [data-act=pgNext]')"): break
        await g.click('#g-card [data-act="pgNext"]'); await g.wait(200)
    need('Торец плитки' not in txt and 'Звёзды и счёт' in txt, 'у партии версии 3 в «Как играть» статья о торце'); await c.close()
# S10b: решатель с полкой на №10 и №13–15 идёт через полку, поэтому PF_PLAY там «не решает одними парами». Сам расклад без полки разбирается: PF_PAIRS ищет без неё
PF_PAIRS = "(()=>{const r=PURE.solve({...__tiles.state(),cap:0},400000);if(r.status!=='solved'||r.moves.some(m=>m.t!=='pair'))return false;__tiles.play(r.moves);return true})()"
async def s_perfecthard(b, e):
    """S10b: «Идеальный расклад» достижим на трудных №10, №13 и №15 — победа одними парами даёт отметку и строку на карточке; победа с полкой на №10 отметки не даёт и показывает цель «без полки»: условие одно на всех номерах"""
    for n in (10, 13, 15):
        g, c = await opened(b, e, 393, 641, q=f'?level={n}', ls=PF_LS(n, [])); need((await g.st())['lvl'] == n and await g.ev(PF_PAIRS), f'№{n}: решатель без полки не нашёл разборку'); t = await pf_card(g); p = await prog(g)
        need(p['best'][str(n)].get('pf') == 1 and p['best'][str(n)]['s'] == 3 and 'Идеальный расклад' in t and 'ideal' in p['marks'], f'№{n}: победа одними парами без отметки: {p["best"][str(n)]} {t}'); await c.close()
    g, c = await opened(b, e, 393, 641, q='?level=10', ls=PF_LS(10, [])); l = await g.ev('PURE.solve(__tiles.state(),200000).moves'); need(any(m['t'] != 'pair' for m in l), '№10: решатель с полкой обошёлся без неё — сценарий устарел')
    await g.ev("__tiles.play(PURE.solve(__tiles.state(),200000).moves);0"); t = await pf_card(g); p = await prog(g)
    need('pf' not in p['best']['10'] and p['best']['10']['s'] == 3 and 'Для идеального расклада — без полки' in ' '.join(t) and 'Идеальный расклад' not in t, f'№10 с полкой: {p["best"]["10"]} {t}'); await c.close()
# ---------- площадка: макет SDK ставится в страницу до кода игры, и исходная страница ведёт себя как сборка для площадки ----------
MOCK_SDK = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mock-sdk.js'), encoding='utf-8').read()
async def s_pfbonus(b, e):
    """Площадка: «Ещё один расклад» после заказа дня открывается за видео площадки; на карточке сказано, что это рекламный ролик; на время показа звук и ввод остановлены; доступ даёт только досмотренное видео, закрытое раньше времени его не даёт"""
    g, c, first = await offered(b, e, q='?level=6', init=MOCK_SDK); need(await g.ev('__tiles.pf.on') and not first, 'площадка не ответила или предложение пришло в первый активный день'); t = await g.text()
    need('Ещё 12 пар за видео' in t and 'рекламный ролик' in t, 'карточка: ' + t); need((await bon(g))['st'] == 'offered' and await g.ev("__mock.log.filter(x=>x==='adv.rew').length") == 0, 'показ начался без согласия')
    o = await ords(g); pr = await prog(g)
    await g.click('#g-card [data-act="bonus"]'); await g.until("!!document.getElementById('mock-ad')", what='видео площадки'); h = await g.ev("__tiles.ad()"); need(h['on'] and h['hushed'], 'звук или ввод не остановлены: ' + str(h))
    await g.until("__tiles.mode()==='day'&&!__tiles.card()&&__tiles.cur().bn===1", what='бонус после видео площадки'); await g.wait(400); h = await g.ev("__tiles.ad()"); need(not h['on'] and not h['hushed'], 'после видео игра не восстановлена: ' + str(h))
    b2 = await bon(g); need(b2['st'] == 'started' and b2['src'] == 'video' and len(b2['keys']) == 1 and await g.ev("__mock.log.filter(x=>x==='adv.rew').length") == 1, str(b2))
    fun = [x for x in json.loads(await g.ls('uzorello-funnel')) if x['e'] == 'ad_rewarded']; need(len(fun) == 1 and fun[0]['place'] == 'bonus' and fun[0]['outcome'] == 'rewarded', 'воронка: ' + str(fun))
    await g.ev("__tiles.play(PURE.solve(__tiles.state(),200000).moves)"); await g.until("__tiles.card()==='done'", what='победа в бонусе'); need(await ords(g) == o and (await prog(g))['pts'] == pr['pts'], 'бонус изменил раму или очки'); await c.close()
    # видео закрыто раньше времени: доступа нет, предложение остаётся
    g, c, _ = await offered(b, e, q='?level=6', init=MOCK_SDK, ls="({...(" + (BEST % 6) + "),'mock-sdk':{ads:'skip'}})"); need(await g.ev("__mock.opt.ads") == 'skip', 'макет площадки не настроен')
    await g.click('#g-card [data-act="bonus"]'); await g.until("__mock.log.includes('adv.rew')&&!document.getElementById('mock-ad')&&!__tiles.ad().on", what='конец показа'); await g.wait(300)
    need((await bon(g))['st'] == 'offered' and await g.ls('tiles-bonus-game') is None and (await g.st())['card'] == 'done' and await g.ev(HASB), 'закрытое видео выдало доступ: ' + str(await bon(g))); await c.close()
    # видео открылось позже, чем игра ждёт ответа: игра отпущена с отказом, а досмотренное видео всё равно открывает расклад — один раз и без нового показа
    g, c, _ = await offered(b, e, q='?level=6', init=MOCK_SDK, ls="({...(" + (BEST % 6) + "),'mock-sdk':{ads:'late'}})"); need(await g.ev("__mock.opt.ads") == 'late', 'макет площадки не настроен'); await g.ev("__tiles.pf.patience.rew=400")
    await g.click('#g-card [data-act="bonus"]'); await g.until("__mock.log.includes('adv.rew')&&!__tiles.ad().on", what='игра отпущена без ответа площадки'); need((await bon(g))['st'] == 'offered' and not await g.ev("!!document.getElementById('mock-ad')"), 'доступ выдан до показа: ' + str(await bon(g)))
    await g.until("!!document.getElementById('mock-ad')", what='опоздавшее видео'); need((await g.ev('__tiles.ad()'))['on'], 'опоздавшее видео не остановило игру')
    await g.until("!document.getElementById('mock-ad')&&!__tiles.ad().on", what='конец опоздавшего видео'); await g.wait(200); b3 = await bon(g); need(b3['st'] == 'granted' and b3['src'] == 'video' and len(b3['keys']) == 1, 'опоздавшая награда не выдана: ' + str(b3))
    need('расклад открыт' in await g.ev("document.getElementById('live').textContent"), 'нет сообщения об открытом раскладе'); await g.wait(400)
    await g.click('#g-card [data-act="bonus"]'); await g.until("__tiles.mode()==='day'&&!__tiles.card()&&__tiles.cur().bn===1", what='бонус после опоздавшего видео'); need(await g.ev("__mock.log.filter(x=>x==='adv.rew').length") == 1, 'потребовался второй показ'); await c.close()
async def s_fxfirst(b, e):
    """Первые минуты: новичка встречает мастерская с целью, главами, планом обновок и заказом дня «после №1»; победа №1 называет обновку и открывает заказ; на №4 — карточка-картинка о замках, плитка под замком не берётся до пары золотых ключей, пара их открывает, отмена запирает снова, перезагрузка партию не меняет"""
    g, c = await opened(b, e, 390, 844, q='?lang=ru', home=True, fx=True); need(await g.scr() == 'home', 'новичка встречает не мастерская')
    h = await g.ev("({way:!!document.querySelector('#scr .home-way'),chips:document.querySelectorAll('#scr .way-ch li').length,plan:document.querySelectorAll('#scr .home-plan li').length,ord:!!document.querySelector('#scr [data-scr=order].ord-lock'),play:document.querySelector('#scr .home-play').textContent,scroll:document.getElementById('scr').scrollHeight>innerHeight+1})")
    need(h['way'] and h['chips'] == 4 and h['plan'] == 2 and h['ord'] and '№1' in h['play'] and not h['scroll'], 'первый экран: ' + str(h))
    await g.tap('play'); await g.wait(400); need(await g.scr() is None and (await g.st())['lvl'] == 1, 'кнопка «Играть №1» не ведёт на поле')
    await g.solve(); await g.won(b=True); need(await g.ev("!!document.querySelector('#g-card [data-act=order]')") and 'Новое в мастерской' in await g.text(), 'победа №1: нет заказа дня или подписи об обновке: ' + await g.text()); await c.close()
    g, c = await opened(b, e, 390, 844, q='?level=4&lang=ru', ls=LEARNT, fx=True); await g.until("__tiles.card()==='fxLock'", what='карточка о замках на №4')
    need(await g.ev("document.querySelectorAll('#g-card .fx-demo .tile').length") == 4 and not await g.ev("[...document.querySelectorAll('#g-card text')].some(t=>+t.getAttribute('font-size')<14)"), 'карточка о замках: не картинка из четырёх плиток или мелкий текст')
    await g.click('#g-card [data-act="close"]'); await g.until("!__tiles.card()", what='карточка о замках закрыта'); await g.wait(200)
    q = await g.ev("(()=>{const s=__tiles.state(),lk=s.tiles.filter(t=>t.lock).map(t=>t.id),keys=s.tiles.filter(t=>t.face===PURE.KEY).map(t=>t.id),top=lk.find(i=>PURE.why(s,i)==='lock');return {lk,keys,top:top==null?null:top,tied:document.querySelectorAll('#g-board .tile.tied').length,deck:__tiles.cur().deck}})()")
    need(len(q['lk']) == 3 and len(q['keys']) == 2 and q['tied'] == 3 and q['deck'].endswith(':x1') and q['top'] is not None, '№4: замки и ключи: ' + str(q))
    await g.tile(q['top']); await g.wait(250); need((await g.st())['sel'] is None and 'под замком' in await g.text('#g-tip'), 'плитка под замком выбралась или нет подсказки: ' + await g.text('#g-tip'))
    await g.pair(*q['keys']); await g.wait(700); need(await g.ev("document.querySelectorAll('#g-board .tile.tied').length") == 0 and await g.ev(f"PURE.open(__tiles.state(),{q['top']})"), 'после пары ключей замки не открылись')
    await g.click('#g-frame [data-act="undo"]'); await g.wait(400); need(await g.ev("document.querySelectorAll('#g-board .tile.tied').length") == 3, 'отмена не вернула замки')
    await g.reload(); await g.wait(300); need(not await g.ev('__tiles.card()') and await g.ev("document.querySelectorAll('#g-board .tile.tied').length") == 3 and await g.ev("__tiles.cur().deck") == q['deck'], 'после перезагрузки партия с замками не та или карточка показана снова')
    await g.solve(); await g.won(b=True); await c.close()
    g, c = await opened(b, e, 390, 844, q='?level=4&flags=fx:0', ls=LEARNT, fx=True); await g.wait(300); need(not await g.ev('__tiles.card()') and not await g.ev("__tiles.state().tiles.some(t=>t.lock||t.ice)") and await g.ev("__tiles.cur().deck") == 'm3:3:base:12:11', 'переключатель fx:0 не убрал особые плитки'); await c.close()
async def s_fxice(b, e):
    """Морозные плитки с №13: карточка-картинка один раз, замёрзшая плитка не берётся и оттаивает, когда убрана плитка рядом; расклад проходится до победы на компьютере"""
    g, c = await opened(b, e, 1440, 900, q='?level=13&lang=en', ls="{'tiles-learn':{first:1,idle:1,other:1,top:1,side:1,level:12,fxLock:1}}", fx=True); await g.until("__tiles.card()==='fxIce'", what='карточка о морозе на №13')
    need(await g.ev("document.querySelectorAll('#g-card .fx-demo .tile').length") == 4, 'карточка о морозе: не картинка'); await g.click('#g-card [data-act="close"]'); await g.until("!__tiles.card()", what='карточка о морозе закрыта'); await g.wait(200)
    f = await g.ev("(()=>{const s=__tiles.state(),ic=s.tiles.filter(t=>t.ice).map(t=>t.id),id=ic.find(i=>PURE.why(s,i)==='ice');return {ic,id:id==null?null:id,near:id==null?[]:PURE.blockers(s.tiles,s.gone,id),frost:document.querySelectorAll('#g-board .tile.frost').length}})()")
    need(len(f['ic']) >= 1 and f['frost'] == len(f['ic']) and f['id'] is not None and f['near'], '№13: морозные плитки: ' + str(f))
    await g.tile(f['id']); await g.wait(250); need((await g.st())['sel'] is None and 'frozen' in await g.text('#g-tip'), 'замёрзшая плитка выбралась или нет подсказки: ' + await g.text('#g-tip'))
    await g.solve(); await g.won(b=True); need(not await g.ev("__tiles.state().tiles.some((t,i)=>!__tiles.state().gone[i])"), 'расклад с морозом не разобран'); await c.close()
# Движок браузера: TILES_BROWSER=chromium|webkit|firefox (по умолчанию chromium). Все три стоят вместе с Playwright
ENGINE = os.environ.get('TILES_BROWSER', 'chromium')
if ENGINE not in ('chromium', 'webkit', 'firefox'): sys.exit('TILES_BROWSER: chromium, webkit или firefox')
async def main():
    names = [k[2:] for k in globals() if k.startswith('s_')]; todo = [n for n in names if not ONLY or n in ONLY]; bad = 0; gate = asyncio.Semaphore(7)
    async with async_playwright() as p:
        b = await launch(p, ENGINE)
        async def one(n):
            nonlocal bad
            async with gate:
                errs = []; t0 = time.time()
                try: await asyncio.wait_for(globals()['s_' + n](b, errs), 150); why = errs and 'ошибка в игре: ' + errs[0]
                except Fail as x: why = str(x) + (' · ошибка в игре: ' + errs[0] if errs else '')
                except Exception as x: why = type(x).__name__ + ' ' + str(x)[:300] + (' · ошибка в игре: ' + errs[0] if errs else '')
                bad += bool(why); print(('НЕТ ' if why else 'ок  ') + n + (' — ' + str(why)[:500] if why else f' · {time.time() - t0:.0f} с'), flush=True)
        await asyncio.gather(*[one(n) for n in todo]); await b.close()
    print(f'{ENGINE}: сценариев {len(todo)}, не прошло {bad}'); sys.exit(1 if bad else 0)
asyncio.run(main())
