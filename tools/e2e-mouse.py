import json, os, sys, time
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] != '-' else os.environ.get('TILES_BASE', 'http://localhost:8780/')
if not BASE.endswith('/'): BASE += '/'
VW = int(os.environ.get('TILES_W', '1440'))
VH = int(os.environ.get('TILES_H', '900'))
TOUCH = os.environ.get('TILES_TOUCH', '') == '1'

PT = '''sel=>{const e=document.querySelector(sel);if(!e)return null;const f=e.querySelector('.t-face')||e,r=f.getBoundingClientRect();
 for(const fy of [.5,.8,.2,.92,.08,.65,.35])for(const fx of [.5,.85,.15,.94,.06,.7,.3]){const x=r.left+r.width*fx,y=r.top+r.height*fy,h=document.elementFromPoint(x,y);if(h&&e.contains(h))return [x,y]}return null}'''

class Fail(Exception): pass

def need(ok, what):
    if not ok: raise Fail(what)

def point(page, sel):
    q = page.evaluate(PT, sel)
    need(q, 'не видно ' + sel)
    return q

def selected(page):
    return page.evaluate('''()=>document.querySelector('#g-board .tile.sel, #g-shelf .tile.sel')?.dataset.id || null''')

def board_ids(page):
    return page.evaluate('''()=>[...document.querySelectorAll('#g-board .tile[data-id]')].map(e=>e.dataset.id)''')

def shelf_ids(page):
    return page.evaluate('''()=>[...document.querySelectorAll('#g-shelf .tile[data-id]')].map(e=>e.dataset.id)''')

def free_board(page):
    return page.evaluate('''()=>[...document.querySelectorAll('#g-board .tile.free[data-id]')].map(e=>({id:e.dataset.id, face:(e.querySelector('use.t-mot')||e.querySelector('use[href^="#m-"]'))?.getAttribute('href')||''}))''')

def wait_ready(page):
    page.wait_for_selector('#g-board .tile[data-id]', timeout=15000)
    t0 = time.time()
    while time.time() - t0 < 8:
        busy = page.evaluate('''()=>document.getAnimations().some(x=>x.animationName==='deal-in') || !!document.querySelector('#scr:not([hidden])')''')
        if not busy: break
        page.wait_for_timeout(50)
    page.wait_for_timeout(400)
    if page.evaluate('''()=>!document.getElementById('scr').hidden'''):
        play = page.locator('#scr [data-scr="play"]')
        if play.count():
            play.first.click()
            page.wait_for_timeout(400)
    page.wait_for_selector('#g-board .tile.free[data-id]', timeout=8000)

def open_game(browser, touch=False):
    ctx = browser.new_context(viewport={'width': VW, 'height': VH}, locale='ru-RU', has_touch=touch, is_mobile=touch)
    page = ctx.new_page()
    page.goto(BASE + '?level=1&lang=ru', wait_until='domcontentloaded')
    page.evaluate('''()=>{
      localStorage.clear(); sessionStorage.clear();
      localStorage.setItem('mock-gd', JSON.stringify({ads:'empty'}));
      localStorage.setItem('mock-sdk', JSON.stringify({ads:'close'}));
      localStorage.setItem('mock-cg', JSON.stringify({ads:'ok'}));
      localStorage.setItem('mock-poki', JSON.stringify({ads:'none'}));
    }''')
    page.goto(BASE + '?level=1&lang=ru', wait_until='domcontentloaded')
    wait_ready(page)
    return ctx, page

def fresh(browser, ctx):
    ctx.close()
    return open_game(browser)

def jitter_click(page, x, y, dx, dy):
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + dx, y + dy)
    page.mouse.up()
    page.wait_for_timeout(120)

def drag_to(page, x, y, tx, ty):
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(tx, ty, steps=14)
    page.mouse.up()
    page.wait_for_timeout(80)

def empty_board_point(page):
    q = page.evaluate('''()=>{
      const board=document.getElementById('g-board'); if(!board) return null;
      const r=board.getBoundingClientRect();
      for (const fy of [0.08,0.92,0.5,0.2,0.8]) for (const fx of [0.08,0.92,0.5,0.2,0.8]) {
        const x=r.left+r.width*fx, y=r.top+r.height*fy, h=document.elementFromPoint(x,y);
        if (h && !h.closest('.tile') && !h.closest('rect.slot') && !h.closest('[data-act]')) return [x,y];
      }
      return null;
    }''')
    need(q, 'нет пустой точки на поле')
    return q

def run_mouse(browser):
    ctx, page = open_game(browser)
    try:
        tiles = free_board(page)
        need(tiles, 'нет свободных плиток')
        tid = tiles[0]['id']
        x, y = point(page, f'#g-board .tile[data-id="{tid}"]')
        for dx, dy in ((6, 6), (0, 9), (10, 0), (15, 10), (9, 0), (0, 15)):
            ctx, page = fresh(browser, ctx)
            tiles = free_board(page)
            tid = tiles[0]['id']
            x, y = point(page, f'#g-board .tile[data-id="{tid}"]')
            jitter_click(page, x, y, dx, dy)
            need(selected(page) == tid, f'клик со сдвигом ({dx},{dy}) не выбрал плитку {tid}, выбрана {selected(page)}')

        ctx, page = fresh(browser, ctx)
        tiles = free_board(page)
        tid = tiles[0]['id']
        x, y = point(page, f'#g-board .tile[data-id="{tid}"]')
        sx, sy = point(page, 'rect.slot[data-cell="0"]')
        drag_to(page, x, y, sx, sy)
        page.wait_for_timeout(700)
        need(tid in shelf_ids(page), f'плитка {tid} не попала на полку: {shelf_ids(page)}')
        other = next(t['id'] for t in free_board(page) if t['id'] != tid)
        ox, oy = point(page, f'#g-board .tile[data-id="{other}"]')
        page.mouse.click(ox, oy)
        page.wait_for_timeout(150)
        need(selected(page) == other, f'после сброса на полку первый клик не выбрал {other}, выбрана {selected(page)}')

        ctx, page = fresh(browser, ctx)
        tiles = free_board(page)
        tid = tiles[0]['id']
        before = board_ids(page)
        x, y = point(page, f'#g-board .tile[data-id="{tid}"]')
        ex, ey = empty_board_point(page)
        need((ex - x) ** 2 + (ey - y) ** 2 >= 64, 'пустая точка слишком близко к плитке')
        drag_to(page, x, y, ex, ey)
        page.wait_for_timeout(200)
        need(tid in board_ids(page) and tid not in shelf_ids(page), f'сброс на поле сдвинул плитку {tid}: поле {board_ids(page)} полка {shelf_ids(page)}')
        need(board_ids(page) == before, 'состав поля изменился после сброса мимо полки')
        nx, ny = point(page, f'#g-board .tile[data-id="{tid}"]')
        page.mouse.click(nx, ny)
        page.wait_for_timeout(150)
        need(selected(page) == tid, f'после сброса мимо полки клик не выбрал {tid}, выбрана {selected(page)}')

        ctx, page = fresh(browser, ctx)
        for _ in range(40):
            if page.locator('#g-card [data-act="next"], #g-card [data-act="details"]').count():
                break
            free = free_board(page)
            pair = None
            for i, a in enumerate(free):
                for b in free[i + 1:]:
                    if a['face'] and a['face'] == b['face']:
                        pair = (a['id'], b['id']); break
                if pair: break
            need(pair, 'на №1 не видно пары: ' + json.dumps(free, ensure_ascii=False))
            for pid in pair:
                px, py = point(page, f'.tile[data-id="{pid}"]')
                page.mouse.click(px, py)
                page.wait_for_timeout(180)
            page.wait_for_timeout(350)
        need(page.locator('#g-card').count() and page.evaluate('''()=>document.querySelectorAll('#g-board .tile[data-id]').length===0 && document.querySelectorAll('#g-shelf .tile[data-id]').length===0'''), 'кликами не удалось пройти №1')
    finally:
        ctx.close()

def run_touch(browser):
    ctx, page = open_game(browser, touch=True)
    try:
        tiles = free_board(page)
        need(tiles, 'нет свободных плиток')
        tid = tiles[0]['id']
        x, y = point(page, f'#g-board .tile[data-id="{tid}"]')
        page.touchscreen.tap(x, y)
        page.wait_for_timeout(150)
        need(selected(page) == tid, f'касание не выбрало плитку {tid}, выбрана {selected(page)}')
    finally:
        ctx.close()

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(args=['--no-sandbox', '--mute-audio'])
        try:
            if TOUCH: run_touch(browser)
            else: run_mouse(browser)
        finally:
            browser.close()
    print(f'ok {BASE} {VW}x{VH}' + (' touch' if TOUCH else ' mouse'))

if __name__ == '__main__':
    try: main()
    except Fail as e:
        print('FAIL', e, file=sys.stderr); sys.exit(1)
