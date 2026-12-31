# Перебор окон в несколько потоков: motion-python tools/sweep.py [шаг для дополнительных сцен]. Шаг обычной сцены — 24.
# Сервер скрипт сам не поднимает: сначала `npm run dev` (порт 8780) в папке игры. Другой адрес — переменной TILES_BASE:
# TILES_BASE=http://localhost:8781/ motion-python tools/sweep.py 72 --quick
import asyncio, json, os, sys, time
from playwright.async_api import async_playwright
from quiet import launch   # браузер только без звука
BASE = os.environ.get('TILES_BASE', 'http://localhost:8780/')
if not BASE.endswith('/'): BASE += '/'
SRC = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'frame-sweep.js'), encoding='utf-8').read() + '\n;0'
# Движок браузера: TILES_BROWSER=chromium|webkit|firefox (по умолчанию chromium)
ENGINE = os.environ.get('TILES_BROWSER', 'chromium')
if ENGINE not in ('chromium', 'webkit', 'firefox'): sys.exit('TILES_BROWSER: chromium, webkit или firefox')
STEP = int(sys.argv[1]) if len(sys.argv) > 1 else 72
QUICK = '--quick' in sys.argv
# окна ТЗ 3.2 (UI-15): 320×568, 360×640, 412×915, 844×390, 1280×800 — вместе с крайними и ходовыми
EXTRA = '[[320,484],[320,568],[360,640],[412,915],[568,282],[568,300],[375,812],[390,844],[812,375],[844,390],[1280,720],[1280,800]]'
jobs = []
for lang in ('ru', 'en'):
    for font in ('', '&font=georgia'):
        jobs.append((lang, font, 'cards', 2, {}))
        jobs.append((lang, font, 'scr6', 2, {}))     # экраны этапа 6: «Имя игрока» и «Стол» с примеркой
        jobs.append((lang, font, 'pf', 2, {}))       # «Уровни» и «Награды» со знаком идеального расклада
        jobs.append((lang, font, 'walls', 2, {}))    # мастерская на трёх стенах и экран «Мастерская восстановлена»
        jobs.append((lang, font, 'rate', 2, {}))     # рейтинг включён: «Таблица дня», мастерская с шестой кнопкой и доской у двери, «Имя игрока», «Что хранит игра»
        jobs.append((lang, font, 'cardsR', 2, {}))   # карточки при включённом рейтинге: правила зачёта, строка о месте, кнопка «Таблица», «Быстрее N % игроков»
        for sc in ('day,got', 'gift,exit', 'train,tips', 'stat,again'): jobs.append((lang, font, sc, 3 if sc[0] == 'g' else 2, {'step': STEP}))
        jobs.append((lang, font, 'plain,tips,stat', 2, {'step': STEP, 'lim': {'r': 2, 'f': 1, 'h': 2}}))     # числа у кнопок помощи с запасом (проверки 4А и 4В)
        jobs.append((lang, font, 'again', 1, {'step': STEP})); jobs.append((lang, font, 'plain,day,exit,tips,stat', 2, {'step': STEP, 'small': True}))
        if not QUICK:
            for cap in (2, 3):
                for ph in ('true', 'false'): jobs.append((lang, font, 'plain', cap, {'step': 24 if cap == 2 else 40, 'phones': [ph == 'true']}))
            jobs.append((lang, font, 'plain,day,tips', 2, {'step': STEP, 'forms': ['base', 'tall']}))
# Экраны поверх игры (этап 6): нет горизонтальной прокрутки, кнопки не меньше 44, текст не обрезан и не за краем, примерка стола квадратная и не мельче 150
SCR6 = """()=>{const S=document.getElementById('scr'),bad=[];
 if(S.scrollWidth>S.clientWidth+1)bad.push('горизонтальная прокрутка');
 for(const e of S.querySelectorAll('button,p,h2')){const r=e.getBoundingClientRect(),n=(e.textContent||e.dataset.scr||'').slice(0,24);if(!r.width)continue;
  if(r.left<-.5||r.right>innerWidth+.5)bad.push('за краем: '+n);
  if(e.tagName==='BUTTON'&&(r.height<43.5||r.width<43.5))bad.push('кнопка мельче 44: '+n);
  if(e.scrollWidth>e.clientWidth+1)bad.push('текст обрезан: '+n)}
 const a=S.querySelector('.tb-art');if(a){const r=a.getBoundingClientRect();if(r.width<149.5||Math.abs(r.width-r.height)>1)bad.push('примерка '+Math.round(r.width)+'×'+Math.round(r.height))}
 return bad}"""
SEED6 = "(()=>{const best={};for(let i=1;i<12;i++)best[i]={p:400+i,s:3,t:60+i,d:'2026-12-20',h:0};localStorage.clear();localStorage.setItem('tiles-progress',JSON.stringify({v:2,hard:{},best,pts:0,days:0,day:null,marks:{},fresh:0,last:{}}));localStorage.setItem('tiles-learn',JSON.stringify({first:1,idle:1,other:1,top:1,side:1,level:9}))})()"
# Мастерская на стене wall (WS-08, WS-04): сцена в окне, стрелки и активные предметы не мельче 44, лежат в сцене и не пересекаются ни между собой,
# ни с «Играть» и кнопками под сценой; стрелок столько, сколько соседних стен; нет горизонтальной прокрутки; каждый предмет стены виден в сцене
# не меньше чем на 85 % своей площади вместе с полем под тень (design.md, «Мастерская»: стена на «Доме» показана целиком)
WALLS = """async wall=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const S=document.getElementById('scr'),bad=[],box=e=>{const r=e.getBoundingClientRect();return {n:(e.getAttribute('aria-label')||e.textContent||'').slice(0,24),l:r.left,t:r.top,r:r.right,b:r.bottom}};
 const art=box(S.querySelector('.home-art')),svg=[...S.querySelectorAll('.home-art > svg')],nav=[...S.querySelectorAll('.ws-nav')].map(box),hot=[...S.querySelectorAll('.ws-hot')].map(box),rest=[...S.querySelectorAll('.home-play,.home-nav button')].map(box);
 const hit=(a,b)=>Math.min(a.r,b.r)-Math.max(a.l,b.l)>1&&Math.min(a.b,b.b)-Math.max(a.t,b.t)>1;
 if(svg.length!==1||+svg[0].dataset.wall!==wall)bad.push('на экране не стена '+wall);
 const low=PURE.homeBox(innerWidth,innerHeight).scroll;   /* окно ниже нижней границы мастерской (design.md, «Экраны»): там сцена с прокруткой, проверяются только стрелки и зоны */
 if(!low&&S.scrollWidth>S.clientWidth+1)bad.push('горизонтальная прокрутка');
 if(!low&&(art.l<-.5||art.r>innerWidth+.5||art.r-art.l<149.5||art.b-art.t<149.5))bad.push('сцена '+Math.round(art.r-art.l)+'×'+Math.round(art.b-art.t));
 if(nav.length!==(wall?1:2))bad.push('стрелок '+nav.length);
 if(!hot.length)bad.push('нет активных предметов');
 for(const a of [...nav,...hot]){if(a.r-a.l<43.5||a.b-a.t<43.5)bad.push('мельче 44: '+a.n);if(a.l<art.l-1||a.t<art.t-1||a.r>art.r+1||a.b>art.b+1)bad.push('за сценой: '+a.n)}
 for(const a of nav)for(const b of [...hot,...rest])if(hit(a,b))bad.push('стрелка на «'+b.n+'»');
 if(nav.length===2&&hit(nav[0],nav[1]))bad.push('стрелки друг на друге');
 for(let i=0;i<hot.length;i++)for(let j=i+1;j<hot.length;j++)if(hit(hot[i],hot[j]))bad.push(hot[i].n+' × '+hot[j].n);
 const vb=svg[0]&&svg[0].getAttribute('viewBox');if(vb!=='0 0 768 768')bad.push('стена показана не целиком: '+vb);
 /* предметы стены: картинки самой сцены (части растянутой рамы лежат во вложенных svg и сюда не входят) */
 const items=svg[0]?[...svg[0].querySelectorAll('image')].filter(i=>i.ownerSVGElement===svg[0]):[];if(items.length<3)bad.push('предметов в сцене '+items.length);
 for(const i of items){const r=i.getBoundingClientRect(),w=Math.min(r.right,art.r)-Math.max(r.left,art.l),h=Math.min(r.bottom,art.b)-Math.max(r.top,art.t),part=w>0&&h>0&&r.width*r.height>0?w*h/(r.width*r.height):0;
  if(part<.85)bad.push('предмет виден на '+Math.round(part*100)+' %: '+((i.getAttribute('href')||i.dataset.h||'').split('/').pop()))}
 return bad}"""
SEED60 = "(()=>{const best={},hard={};for(let i=1;i<=60;i++){best[i]={p:400+i,s:3,t:60+i,d:'2026-12-20',h:0};if(i>=10&&i%5===0)hard[i]='2026-12-20'}localStorage.clear();localStorage.setItem('tiles-progress',JSON.stringify({v:2,hard,best,pts:0,days:0,day:null,marks:{},fresh:0,last:{}}));localStorage.setItem('tiles-learn',JSON.stringify({first:1,idle:1,other:1,top:1,side:1,level:9}))})()"
async def sweep_walls(g, lang, font):
    """«Дом» на стенах 0, 1 и 2 и экран «Мастерская восстановлена» на сетке окон: ширины от 320 до 1280 с шагом STEP, четыре высоты, и окна ТЗ"""
    wins = json.loads(EXTRA) + [[w, h] for w in range(320, 1281, STEP) for h in (282, 390, 568, 812)]; n = 0; fails = 0
    await g.goto(f'{BASE}?lang={lang}{font}'); await g.evaluate(SEED60); await g.reload(); await g.wait_for_timeout(400)
    await g.evaluate("__tiles.scr()&&__tiles.closeScreen(true);__tiles.openScreen('home');0"); await g.wait_for_timeout(500)
    for wall in (0, 1, 2):
        if wall:
            if wall == 2: await g.evaluate("document.querySelector('#scr .ws-nav[data-v=\"0\"]').click();0"); await g.wait_for_timeout(450)
            await g.evaluate(f"document.querySelector('#scr .ws-nav[data-v=\"{wall}\"]').click();0"); await g.wait_for_timeout(450)
        for w, h in wins:
            await g.set_viewport_size({'width': w, 'height': h}); r = await g.evaluate(WALLS, wall); n += 1
            if r: fails += 1; print(f'    {lang} стена {wall} {w}×{h}: ' + '; '.join(r[:3]))
    await g.evaluate("__tiles.closeScreen(true);__tiles.openScreen('fin');0"); await g.wait_for_timeout(450)
    for w, h in wins:
        await g.set_viewport_size({'width': w, 'height': h}); r = await g.evaluate(SCR6); n += 1
        if r: fails += 1; print(f'    {lang} финал {w}×{h}: ' + '; '.join(r[:3]))
    return {'count': n, 'fails': fails}
# Рейтинг включён (адрес никуда не ведёт, ответы сервера подставлены): таблица из двадцати строк с длинными именами и своей строкой отдельно, место 1021 из 1234
RATE_Q = '&rate=http://127.0.0.1:9/'
RATE_LS = "(()=>{const d=new Date().toJSON().slice(0,10);localStorage.setItem('tiles-rate',JSON.stringify({q:[],at:{},v:{1:{s:'personal',r:'delay',f:46}},day:{d,p:1021,t:1234},open:d}))})()"
RATE_MOCK = "(()=>{const d=__tiles.utcDay(),top=[];for(let i=0;i<20;i++)top.push({place:i+1,alias:i%3?[i%12,(i*5)%12,1+i*5%99]:null,no:900+i,time:61000+i*1500,score:3068-i});__tiles.rate.set({d,at:Date.now()+1e9,med:95000,data:{ok:true,open:true,total:1234,top,me:{place:1021,alias:[3,4,99],no:5,time:754000,score:1980}}})})()"
RANK = """()=>{const S=document.getElementById('scr'),bad=[];
 if(S.scrollWidth>S.clientWidth+1)bad.push('горизонтальная прокрутка');
 for(const e of S.querySelectorAll('button,p,h2,td,th,span')){const r=e.getBoundingClientRect(),n=(e.textContent||e.dataset.scr||'').slice(0,24);if(!r.width)continue;
  if(r.left<-.5||r.right>innerWidth+.5)bad.push('за краем: '+n);
  if(e.tagName==='BUTTON'&&(r.height<43.5||r.width<43.5))bad.push('кнопка мельче 44: '+n);
  if(e.tagName!=='BUTTON'&&parseFloat(getComputedStyle(e).fontSize)<14)bad.push('текст мельче 14: '+n);
  if(e.scrollWidth>e.clientWidth+1&&e.tagName!=='SPAN')bad.push('текст обрезан: '+n)}
 const rows=S.querySelectorAll('.day-t tbody tr').length;if(S.querySelector('.day-t')&&rows!==21)bad.push('строк '+rows);
 return bad}"""
async def sweep_rate(g, lang, font):
    """«Таблица дня» (полная и недоступная), мастерская на стенах 0 и 1 с шестой кнопкой и доской у двери, «Имя игрока» и «Что хранит игра» при включённом рейтинге — на той же сетке окон"""
    wins = json.loads(EXTRA) + [[w, h] for w in range(320, 1281, STEP) for h in (282, 390, 568, 812)]; n = 0; fails = 0
    await g.goto(f'{BASE}?lang={lang}{RATE_Q}{font}'); await g.evaluate(SEED60); await g.evaluate(RATE_LS); await g.reload(); await g.wait_for_timeout(400); await g.evaluate(RATE_MOCK)
    async def run(name, check, arg=None):
        nonlocal n, fails
        for w, h in wins:
            await g.set_viewport_size({'width': w, 'height': h}); r = await (g.evaluate(check, arg) if arg is not None else g.evaluate(check)); n += 1
            if r: fails += 1; print(f'    {lang} {name} {w}×{h}: ' + '; '.join(r[:3]))
    await g.evaluate("__tiles.scr()&&__tiles.closeScreen(true);__tiles.openScreen('rank');0"); await g.wait_for_timeout(450)
    if await g.evaluate("document.querySelectorAll('#scr .day-t tbody tr').length") != 21: fails += 1; print(f'    {lang} таблица дня: строк не 21')
    await run('таблица дня', RANK)
    await g.evaluate("__tiles.rate.set({d:__tiles.utcDay(),at:Date.now()+1e9,med:0,data:false});__tiles.closeScreen(true);__tiles.openScreen('rank');0"); await g.wait_for_timeout(300); await run('таблица недоступна', RANK)
    await g.evaluate(RATE_MOCK)
    for kind in ('name', 'data'):
        await g.evaluate(f"__tiles.closeScreen(true);__tiles.openScreen('{kind}');0"); await g.wait_for_timeout(300); await run(kind, SCR6)
    await g.evaluate("__tiles.closeScreen(true);__tiles.openScreen('home');0"); await g.wait_for_timeout(500)
    if await g.evaluate("document.querySelectorAll('#scr .home-nav button').length") != 6: fails += 1; print(f'    {lang} мастерская: кнопок не шесть')
    await run('стена 0 с таблицей', WALLS, 0)
    await g.evaluate("document.querySelector('#scr .ws-nav[data-v=\"1\"]').click();0"); await g.wait_for_timeout(450)
    if not await g.evaluate("!!document.querySelector('#scr .ws-hot[data-scr=rank]')"): fails += 1; print(f'    {lang} стена 1: доска не кнопка')
    await run('стена 1 с доской', WALLS, 1)
    return {'count': n, 'fails': fails}
# «Уровни» и «Награды» со знаком идеального расклада (S10a): знак не мельче 14, лежит в своей плитке, не касается номера и короны;
# в таблице раскладов знак стоит в одной строке со звёздами (высота строк одна)
PFS = """()=>{const S=document.getElementById('scr'),bad=[];let seen=0;
 for(const n of S.querySelectorAll('.nd.done')){const m=n.querySelector('.nd-t .pf');if(!m)continue;seen++;const o=n.getBoundingClientRect(),r=m.getBoundingClientRect(),c=n.querySelector('.nd-t .crown'),q=document.createRange();q.selectNode(n.querySelector('.nd-t').firstChild);const d=q.getBoundingClientRect(),at='№'+n.dataset.n+': ';
  if(r.width<13.5||r.height<13.5)bad.push(at+'знак мельче 14');if(r.left<o.left+2||r.right>o.right-2||r.top<o.top+2)bad.push(at+'знак за плиткой');if(r.left<d.right+3)bad.push(at+'знак на номере');
  if(c){const k=c.getBoundingClientRect();if(k.left<r.right+1)bad.push(at+'знак на короне');if(k.right>o.right-2)bad.push(at+'корона за плиткой')}}
 const rows=[...S.querySelectorAll('.rec tbody tr')];if(rows.length){const h=rows.map(r=>Math.round(r.getBoundingClientRect().height)),pf=rows.filter(r=>r.querySelector('.pf'));seen+=pf.length;if(Math.max(...h)-Math.min(...h)>2)bad.push('строки таблицы раскладов разной высоты: '+Math.min(...h)+'…'+Math.max(...h));
  for(const r of pf){const m=r.querySelector('.pf').getBoundingClientRect(),c=r.cells[1].getBoundingClientRect(),n=r.cells[2].getBoundingClientRect();if(m.width<13.5)bad.push('знак в таблице мельче 14');if(m.right>n.left+1||m.right>c.right+1)bad.push('знак в таблице заходит на счёт')}}
 if(!seen)bad.push('знака идеального расклада на экране нет');
 return bad}"""
SEEDPF = "(()=>{const best={},hard={};for(let i=1;i<=60;i++){best[i]={p:3400+i,s:3,t:590+i*7,d:'2026-12-20',h:1,...(i>2&&i%3?{pf:1}:{})};if(i>=10&&i%5===0)hard[i]='2026-12-20'}localStorage.clear();localStorage.setItem('tiles-progress',JSON.stringify({v:3,hard,best,pts:0,days:0,day:null,marks:{ideal:'2026-12-20'},fresh:0,last:{},next:61,tries:{}}));localStorage.setItem('tiles-learn',JSON.stringify({first:1,idle:1,other:1,top:1,side:1,level:9}))})()"
async def sweep_pf(g, lang, font):
    """«Уровни» и «Награды» (таблица раскладов раскрыта) с отметками идеального расклада, в том числе у трудных номеров с короной, — на той же сетке окон"""
    wins = json.loads(EXTRA) + [[w, h] for w in range(320, 1281, STEP) for h in (282, 390, 568, 812)]; n = 0; fails = 0
    await g.goto(f'{BASE}?lang={lang}{font}'); await g.evaluate(SEEDPF); await g.reload(); await g.wait_for_timeout(400)
    for kind in ('path', 'awards'):
        await g.evaluate(f"__tiles.scr()&&__tiles.closeScreen(true);__tiles.openScreen('{kind}');0"); await g.wait_for_timeout(450)
        if kind == 'awards': await g.evaluate("document.querySelector('#scr details').open=true;0")
        for w, h in wins:
            await g.set_viewport_size({'width': w, 'height': h}); r = (await g.evaluate(SCR6)) + (await g.evaluate(PFS)); n += 1
            if r: fails += 1; print(f'    {lang} {kind} {w}×{h}: ' + '; '.join(r[:3]))
    return {'count': n, 'fails': fails}
async def sweep_scr6(g, lang, font):
    """«Имя игрока» и «Стол» (с примеркой другого стола) на сетке окон: ширины от 320 до 1280 с шагом STEP, четыре высоты, и окна ТЗ"""
    wins = json.loads(EXTRA) + [[w, h] for w in range(320, 1281, STEP) for h in (282, 390, 568, 812)]; n = 0; fails = 0
    await g.goto(f'{BASE}?lang={lang}{font}'); await g.evaluate(SEED6); await g.reload(); await g.wait_for_timeout(400)
    for kind in ('name', 'table'):
        await g.evaluate("__tiles.closeScreen&&__tiles.scr()&&__tiles.closeScreen(true);__tiles.openScreen('settings');0"); await g.wait_for_timeout(450); await g.click(f'#scr [data-scr="{kind}"]'); await g.wait_for_timeout(450)
        if kind == 'table': await g.click('#scr [data-scr="tpick"][data-v="plank"]'); await g.wait_for_timeout(200)
        if await g.evaluate('__tiles.scr()') != kind: fails += 1; print(f'    {lang} {kind}: экран не открылся'); continue
        for w, h in wins:
            await g.set_viewport_size({'width': w, 'height': h}); r = await g.evaluate(SCR6); n += 1
            if r: fails += 1; print(f'    {lang} {kind} {w}×{h}: ' + '; '.join(r[:3]))
    return {'count': n, 'fails': fails}
async def main():
    t0 = time.time(); bad = 0; q = asyncio.Queue()
    for j in jobs:
        if ('--cards' not in sys.argv or j[2] in ('cards', 'cardsR')) and ('--scr' not in sys.argv or j[2] in ('scr6', 'walls', 'rate', 'pf')): q.put_nowait(j)     # --cards — только карточки, --scr — только экраны этапа 6, рейтинга и стены мастерской
    async with async_playwright() as p:
        async def worker():
            nonlocal bad
            b = await launch(p, ENGINE)
            while not q.empty():
                lang, font, sc, cap, o = q.get_nowait(); g = await b.new_page(); g.set_default_timeout(200000)
                if sc == 'walls':
                    r = await sweep_walls(g, lang, font); bad += r['fails']; await g.close(); print(f"{'НЕТ' if r['fails'] else 'ок '} {lang} {'georgia' if font else 'осн.'} стены мастерской и финал окон {r['count']} нарушений {r['fails']}", flush=True); continue
                if sc == 'rate':
                    r = await sweep_rate(g, lang, font); bad += r['fails']; await g.close(); print(f"{'НЕТ' if r['fails'] else 'ок '} {lang} {'georgia' if font else 'осн.'} экраны рейтинга окон {r['count']} нарушений {r['fails']}", flush=True); continue
                if sc == 'pf':
                    r = await sweep_pf(g, lang, font); bad += r['fails']; await g.close(); print(f"{'НЕТ' if r['fails'] else 'ок '} {lang} {'georgia' if font else 'осн.'} знак идеального расклада окон {r['count']} нарушений {r['fails']}", flush=True); continue
                if sc == 'scr6':
                    r = await sweep_scr6(g, lang, font); bad += r['fails']; await g.close(); print(f"{'НЕТ' if r['fails'] else 'ок '} {lang} {'georgia' if font else 'осн.'} экраны этапа 6 окон {r['count']} нарушений {r['fails']}"); continue
                await g.goto(f'{BASE}?lang={lang}&level=128{RATE_Q if sc == "cardsR" else ""}{font}'); await g.wait_for_timeout(300)
                if sc == 'cardsR': await g.evaluate(RATE_LS)
                await g.evaluate(f'__tiles.closeCard();__tiles.cap({cap});0'); await g.evaluate(SRC)
                if sc in ('cards', 'cardsR'): r = json.loads(await g.evaluate('async()=>JSON.stringify(await sweepCards(48))')); n = r['count']
                else: r = json.loads(await g.evaluate('async o=>JSON.stringify(await sweepFrames(o.step,' + EXTRA + ',o))', {**o, 'scenes': sc.split(',')})); n = r['count']['all']
                bad += r['fails']; await g.close()
                print(f"{'НЕТ' if r['fails'] else 'ок '} {lang} {'georgia' if font else 'осн.'} {sc} мест {cap} {'малые' if o.get('small') else ''}{'запас ' if o.get('lim') else ''}{'/'.join(o.get('forms', []))} окон {n} нарушений {r['fails']}" + (f" сокращено {r['cut']}" if r.get('cut') else '') + (' ' + json.dumps(r['kinds'], ensure_ascii=False)[:2400] if r['fails'] else ''), flush=True)
            await b.close()
        await asyncio.gather(*[worker() for _ in range(8)])
    print(f'{ENGINE}: всего нарушений {bad}, {time.time() - t0:.0f} с'); sys.exit(1 if bad else 0)
asyncio.run(main())
