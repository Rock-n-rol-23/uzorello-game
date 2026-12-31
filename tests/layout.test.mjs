import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PURE} from './pure.mjs';
import * as FIT from '../mockups/fit.mjs';

const cut = x => x.split('/* fit:start')[1].split('/* fit:end */')[0].replace(/^[^\n]*\n/, '').replace(/^export /gm, '').trim();
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
test('копия расчёта в index.html совпадает с mockups/fit.mjs', () =>
  assert.equal(cut(read('../index.html')), cut(read('../mockups/fit.mjs'))));
test('габарит из задачи 2 равен габариту расчёта', () => assert.deepEqual(PURE.LIMIT, PURE.BOXES));
test('названные экраны: общая форма даёт плитку от 40', () => {
  for (const [group, list] of FIT.MATRIX) for (const [W, H] of list) {
    const phone = group !== 'компьютер', r = PURE.fitShape(W, H, PURE.BOXES.base, phone);
    assert.deepEqual(r, FIT.fitShape(W, H, FIT.BASE, phone), `${W}×${H}`);
    assert.ok(r.T >= 40, `${W}×${H}`);
  }
});
test('образцы design.md: форма и плитка', () => {
  const f = (W, H, phone) => { const r = PURE.fit(W, H, PURE.BOXES, phone); return [r.shape, r.T, r.frame, r.labels]; };
  assert.deepEqual(f(375, 812, true), ['tall', 49, 'portrait', true]);
  assert.deepEqual(f(360, 560, true), ['base', 48, 'portrait', false]);
  assert.deepEqual(f(812, 375, true), ['base', 54, 'wide', true]);
  assert.deepEqual(f(640, 360, true), ['base', 51, 'wide', false]);
  assert.deepEqual(f(1280, 720, false), ['base', 94, 'wide', true]);
});
test('pickForm: высокая на высоком телефоне, общая на низком, на боку и когда высокой нет', () => {
  assert.equal(PURE.pickForm(390, 844, true, true), 'tall');
  assert.equal(PURE.pickForm(375, 667, true, true), 'tall');           /* компактная панель: 45 против 50 */
  assert.equal(PURE.pickForm(375, 667, true, true, false), 'base');    /* №1–7 считаются по прежней рамке */
  assert.equal(PURE.pickForm(360, 640, true, true), 'base');           /* низ 132: высокая дала бы 42 против 48, меньше 0,9 */
  assert.equal(PURE.pickForm(844, 390, true, true), 'base');
  assert.equal(PURE.pickForm(390, 844, false, true), 'base');
});
test('поворот на бок в высокой форме: плитка меньше 40, но расчёт цел', () => {
  const r = PURE.fitShape(844, 390, PURE.BOXES.tall, true);
  assert.equal(r.T, 35); assert.equal(r.small, true);
});
test('окно меньше поддерживаемого: числа конечны, плитка не меньше 1, поле не на рамке', () => {
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const box of [PURE.BOXES.base, PURE.BOXES.tall]) {
    for (const [W, H] of [[0, 0], [100, 50], [300, 400], [500, 250]]) {
      const r = PURE.fitShape(W, H, box, true); assert.ok(r.T >= 1);
      for (const q of [r.zone, r.nav, r.tools, r.board]) for (const v of Object.values(q)) assert.ok(Number.isFinite(v), `${W}×${H}`);
    }
    for (const [W, H] of [[300, 400], [500, 250]]) {
      const r = PURE.fitShape(W, H, box, true);
      assert.equal(hit(r.board, r.nav) || hit(r.board, r.tools), false, `${W}×${H}`);
    }
  }
});
test('tileH: высота плитки округляется вниз', () => assert.deepEqual([40, 49, 94].map(PURE.tileH), [52, 63, 122]));
test('расчёт: постоянные и вспомогательные функции блока видны снаружи', () => {
  assert.equal(PURE.TILE.min, 40); assert.equal(PURE.supported(320, 484, true), true); assert.equal(PURE.supported(568, 290, false), false);
  assert.equal(PURE.clamp(5, 0, 3), 3); assert.equal(PURE.lerp(5, 0, 10, 100, 200), 150);
  assert.equal(typeof PURE.fit, 'function'); assert.equal(typeof PURE.fitShape, 'function');
});

test('A-03: в вертикальном окне до 720 шапка и низ вместе не больше 188 (низ 132 с воздухом под кнопками), плитка как в таблице design.md', () => {
  const tall = (W, H) => PURE.fitShape(W, H, PURE.BOXES.tall, true);
  for (let H = 484; H <= 720; H += 4) for (const W of [320, 360, 390, 430]) { const r = tall(W, H); if (r.frame === 'portrait') assert.ok(r.nav.h + r.tools.h <= 188 && !r.labels, `${W}×${H}`); }
  assert.deepEqual([[320, 568], [360, 640], [375, 667], [390, 664]].map(([W, H]) => tall(W, H).T), [36, 42, 45, 45]);
  assert.ok(tall(390, 844).T >= 50 && tall(390, 844).labels); assert.ok(tall(430, 932).T >= 56);
});
test('компактная панель не мигает около границы: включается на 720, отпускает на 760', () => {
  const at = (H, labels) => PURE.fitShape(390, H, PURE.BOXES.tall, true, {frame: 'portrait', labels}).labels;
  assert.deepEqual([at(720, true), at(721, true), at(740, false), at(760, false), at(761, false)], [false, true, false, false, true]);
});
