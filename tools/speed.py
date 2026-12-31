# T-A6: скорость на поле в 144 плитки и на №6, процессор замедлен в 4 и 6 раз (как недорогой телефон), 12 пар подряд.
# Запуск: npm run dev, затем motion-python tools/speed.py [адрес]. Код выхода 1, если кадров меньше 50 в секунду или есть задержка от 100 мс.
# Меряет ходы; «Подсказка» и «Перемешать» считают дольше и сюда не входят
import asyncio, json, os, sys
from playwright.async_api import async_playwright
from quiet import launch   # браузер только без звука
# адрес — первым аргументом или переменной TILES_BASE, как у tools/e2e.py; по умолчанию сервер npm run dev
BASE = sys.argv[1] if len(sys.argv) > 1 else os.environ.get('TILES_BASE', 'http://localhost:8780/')
if not BASE.endswith('/'): BASE += '/'
JS='''async (moves)=>{const wait=ms=>new Promise(r=>setTimeout(r,ms)),fr=[],lt=[];let on=true,last=performance.now();
 const po=new PerformanceObserver(l=>l.getEntries().forEach(e=>lt.push(Math.round(e.duration))));po.observe({entryTypes:['longtask']});
 const tick=t=>{if(!on)return;const n=performance.now();fr.push(n-last);last=n;requestAnimationFrame(tick)};requestAnimationFrame(tick);
 const m=PURE.solve(__tiles.state(),20000).moves.slice(0,moves);await wait(300);fr.length=0;lt.length=0;const tap=[];
 for(const q of m){let t=performance.now();__tiles.tap(q.a);tap.push(performance.now()-t);await wait(120);t=performance.now();__tiles.tap(q.b);tap.push(performance.now()-t);await wait(700)}
 on=false;fr.sort((a,b)=>a-b);tap.sort((a,b)=>a-b);const p=(a,q)=>+a[Math.min(a.length-1,Math.floor(a.length*q))].toFixed(1);
 return {n:__tiles.state().tiles.length,frames:fr.length,avgFps:+(1000*fr.length/fr.reduce((a,b)=>a+b,0)).toFixed(1),p95:p(fr,.95),p99:p(fr,.99),max:p(fr,1),tapMed:p(tap,.5),tapMax:p(tap,1),long:lt.length,longMax:Math.max(0,...lt)}}'''
# большое одиночное поле карты (132 плитки); TILES_BIG=49 — самое большое, 144 плитки
BIG=int(os.environ.get('TILES_BIG','28'))
# «Путь» с шестьюдесятью узлами и «Награды»: сколько занимает открытие
OPEN='''async()=>{const r={};for(const k of ['path','awards']){const t=performance.now();__tiles.openScreen(k);await new Promise(q=>requestAnimationFrame(()=>requestAnimationFrame(q)));r[k]=Math.round(performance.now()-t);__tiles.closeScreen()}return r}'''
async def main():
    async with async_playwright() as p:
        b=await launch(p,'chromium'); bad=[]
        for rate in (4,6):
            for n in (BIG,6):
                c=await b.new_context(viewport={'width':390,'height':844},device_scale_factor=3,has_touch=True,is_mobile=True); g=await c.new_page()
                await g.goto(f'{BASE}?level={n}'); await g.wait_for_timeout(400)
                s=await c.new_cdp_session(g); await s.send('Emulation.setCPUThrottlingRate',{'rate':rate})
                r=await g.evaluate(JS,12); ok=r['avgFps']>=50 and r['longMax']<100; bad.append(ok); o=await g.evaluate(OPEN) if n==BIG else {}; bad.append(all(v<400 for v in o.values())); print('ок ' if ok else 'НЕТ',f'×{rate} №{n}',json.dumps(r),'открытие, мс:',json.dumps(o),flush=True); await c.close()
        await b.close(); sys.exit(0 if all(bad) else 1)
asyncio.run(main())
