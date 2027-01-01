/* Экраны этапа 2 (ТЗ 3.2): встроенные копии сцены и рисунков, палитры глав, размеры мастерской, бюджет первой загрузки */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {stampPage} from '../tools/stamp.mjs';
import {PURE as P} from './pure.mjs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8'), page = read('index.html');
const block = (s, name) => { const m = s.match(new RegExp('/\\*<' + name + '>\\*/([\\s\\S]*?)/\\*</' + name + '>\\*/')); assert.ok(m, 'нет блока ' + name); return m[1].trim(); };

test('встроенная сцена мастерской равна art/workshop.mjs', () => { assert.equal(block(page, 'ws'), block(read('art/workshop.mjs'), 'ws')); });
test('встроенные рисунки версии 2 равны art/motifs-3.mjs', () => { assert.equal(block(page, 'art3'), block(read('art/motifs-3.mjs'), 'art3')); });
test('TL-03: новым рисункам (в их числе «Прялка», 42) цвет ручки и деталей не подменяется тушью семьи', () => {
  const line = page.split('\n').find(l => l.includes('const N = ART3('));
  assert.ok(line && !line.includes('m.h = ink') && !/includes\(i\)/.test(line), 'новые рисунки проходят через список прежних исключений');
  assert.ok(P.ART_NEW.includes(42) && P.ART_NEW.length === 11);
});

/* относительная яркость и контраст по WCAG */
const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const mix = (a, b, k) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * k + parseInt(b.slice(i, i + 2), 16) * (1 - k)).toString(16).padStart(2, '0')).join('');
const vars = k => Object.fromEntries(P.THEME_VARS.map((n, i) => [n, P.THEMES[k][i]]));

test('CH-02: четыре палитры, в каждой 61 значение из приложения Г и 12 оттенков торца по семьям (рисунки версии 4)', () => {
  assert.deepEqual(Object.keys(P.THEMES), ['pech', 'gzhel', 'khokhloma', 'gorodets']); assert.equal(P.THEME_VARS.length, 73); assert.equal(new Set(P.THEME_VARS).size, 73);
  assert.deepEqual(P.THEME_VARS.slice(61), [...[1, 2, 3, 4, 5, 6].map(n => 't-fe' + n), ...[1, 2, 3, 4, 5, 6].map(n => 't-ff' + n)]);
  for (const k of Object.keys(P.THEMES)) {
    assert.equal(P.THEMES[k].length, 73, k);
    for (const [n, v] of Object.entries(vars(k))) assert.ok(n === 't-dim-a' ? /^\.\d+$/.test(v) : /^#[0-9A-F]{6}$/i.test(v), `${k} ${n}: ${v}`);
  }
  assert.deepEqual(P.THEMES_ON, ['pech', 'gzhel', 'khokhloma', 'gorodets']);
  assert.deepEqual(P.CHAPTERS.map(c => c.theme), ['pech', 'gzhel', 'khokhloma', 'gorodets']);
});
test('§11.2: контраст краски узора с плиткой и текста со столом — как в таблице ТЗ и не ниже 4,5', () => {
  const want = {pech: [5.8, 9.6], gzhel: [4.8, 11.9], khokhloma: [4.7, 14.8], gorodets: [5.4, 9.3]};
  for (const k of Object.keys(P.THEMES)) {
    const v = vars(k), ink = Math.min(...[1, 2, 3, 4, 5, 6].map(i => cr(v['gl' + i], v['t-face']))), text = cr(v['g-ink'], v['g-bg']);
    assert.ok(ink >= 4.5 && Math.abs(ink - want[k][0]) < .06, `${k}: краска на плитке ${ink.toFixed(2)}`);
    assert.ok(text >= 4.5 && Math.abs(text - want[k][1]) < .06, `${k}: текст на столе ${text.toFixed(2)}`);
  }
});
test('CH-02, UI-17: текст экранов читается в каждой палитре — не ниже 4,5 на своей подложке', () => {
  /* верх экрана подсвечен: к цвету стола подмешано 40 % света (так в стиле .scr). Доля берётся из стиля, чтобы тест следил за настоящим значением */
  const m = page.match(/\.scr \{[^}]*color-mix\(in srgb, var\(--g-glow\) (\d+)%, var\(--g-bg\)\)/); assert.ok(m, 'в стиле .scr нет подмешивания света'); const k = +m[1] / 100;
  assert.match(page, /\.nd\.done \.nd-c \{ color: inherit; \}/);
  for (const th of Object.keys(P.THEMES)) {
    const v = vars(th), top = mix(v['g-glow'], v['g-bg'], k);
    const pairs = [['g-ink', v['g-bg']], ['g-ink2', v['g-bg']], ['g-ink', top], ['g-ink2', top], ['btn-ink', v['t-face']], ['btn-ink', v['t-face2']], ['btn-ink', v['btn-face']], ['btn-ink', v['btn-face2']],
      ['chip-ink', v.chip], ['card-ink', v.card], ['card-ink2', v.card], ['card-ink', v['card-well']], ['pri-ink', v.pri], ['g-ink', v.tip], ['badge-ink', v.badge]];
    for (const [a, bg] of pairs) assert.ok(cr(v[a], bg) >= 4.5, `${th}: ${a} на ${bg} — ${cr(v[a], bg).toFixed(2)}`);
  }
});

test('UI-15: мастерская помещается без прокрутки в вертикальном окне от 320×480 и в широком от 520×320; сцена не меньше 150, столбец не уже 280', () => {
  const H = P.HOME; let n = 0;
  for (let w = 320; w <= 1920; w += 20) for (let h = 320; h <= 1200; h += 20) {
    if (!P.fit(w, h)) continue;
    for (const extra of [0, 20]) {
      const B = P.homeBox(w, h, extra), at = `${w}×${h}+${extra}`; n++;
      assert.ok(B.sw >= H.minH && B.sh >= H.minH && B.sw <= H.maxW && B.sh <= H.maxW, `${at}: сцена ${B.sw}×${B.sh}`);
      assert.ok(B.sw / B.sh <= H.ratio + .01 && B.sw >= B.sh - 1, `${at}: вид сцены ${B.sw}×${B.sh}`);
      assert.ok(B.cw >= Math.min(280, w - 2 * H.pad), `${at}: столбец ${B.cw}`);
      if (B.wide) assert.ok(B.sw + H.gap + B.cw + 2 * H.pad <= w || B.scroll, `${at}: по ширине`);
      /* нижние границы: вертикальный вид без прокрутки от высоты 480, широкий — от 520×320; в окнах меньше экран листается */
      if ((!B.wide && h >= 480) || (B.wide && w >= 520)) assert.equal(B.scroll, false, `${at}: экран листается`);
      const [, y0, vw, vh] = B.view.split(' ').map(Number); assert.ok(vw === 768 && y0 >= 0 && y0 + vh <= 768.5, `${at}: кадр ${B.view}`);
    }
  }
  assert.ok(n > 3000);
  for (const [w, h] of [[320, 568], [360, 640], [412, 915], [844, 390], [1280, 800]]) assert.equal(P.homeBox(w, h, 20).scroll, false, `${w}×${h}`);
  assert.equal(P.homeBox(1280, 800).big, true); assert.equal(P.homeBox(844, 390).big, false); assert.ok(P.homeBox(1280, 800).cw >= 420);
});

test('WS-11: первая загрузка — страница без иллюстраций мастерской, не больше 176 КБ в gzip', () => {
  const built = stampPage(page, {sha: 'abc1234', stamp: '2026-12-24T12:00:00Z', url: 'https://example.test/x/', title: 'Узорелло — найди пару', text: 'Текст'});
  const kb = gzipSync(Buffer.from(built)).length / 1024;
  assert.ok(kb <= 176, `страница ${kb.toFixed(1)} КБ gzip`);
  assert.ok(!/<img[^>]+ws\//.test(built) && !/<link[^>]+ws\//.test(built), 'иллюстрации мастерской не должны стоять в разметке страницы');
  assert.ok(!/data:image\/webp/.test(built), 'иллюстрации не встроены в страницу');
});
test('§15.3: заказы из строки сохраняются при переносе вместе с прогрессом', () => {
  const cur = {pr: P.newProgress(), main: null, panno: null, set: {}}, data = {pr: P.newProgress(), main: null, panno: null, orders: {best: {'2026-12-24': 300}}, set: {}, at: ''};
  assert.deepEqual(P.importApply(cur, data).orders.best, {'2026-12-24': 300});
  assert.deepEqual(P.importApply({...cur, orders: {best: {'2026-12-24': 500, '2026-12-23': 100}}}, data).orders.best, {'2026-12-24': 500, '2026-12-23': 100});
  assert.match(page, /'tiles-orders': JSON\.stringify\(r\.orders\)/);
});
