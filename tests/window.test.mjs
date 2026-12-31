import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';

/* Окно меньше поддерживаемого: экран рисуется для ближайшего поддерживаемого окна той же пропорции и уменьшается целиком.
   Так в малом окне ничего не накладывается и не уходит за край: всё, что проверено на поддерживаемых окнах, остаётся верным. */
test('virtual: поддерживаемое окно рисуется как есть', () => {
  for (const [W, H, phone] of [[320, 484, true], [375, 812, true], [568, 282, true], [568, 300, false], [1280, 720, false], [2000, 1300, false]])
    assert.deepEqual(PURE.virtual(W, H, phone), {w: W, h: H, s: 1, x: 0, y: 0});
});
test('virtual: малое окно получает поддерживаемое окно и масштаб меньше единицы', () => {
  for (const [W, H, phone] of [[500, 250, true], [560, 240, true], [250, 500, true], [240, 200, true], [300, 400, true], [567, 299, false], [1, 1, true], [319, 2000, true], [3000, 100, false]]) {
    const v = PURE.virtual(W, H, phone);
    assert.ok(PURE.supported(v.w, v.h, phone), `${W}×${H}: ${v.w}×${v.h} не поддерживается`);
    assert.ok(v.s > 0 && v.s < 1, `${W}×${H}: масштаб ${v.s}`);
    assert.ok(v.w * v.s <= W + 1e-9 && v.h * v.s <= H + 1e-9, `${W}×${H}: не помещается`);
    assert.ok(v.x >= 0 && v.y >= 0 && Math.abs(v.x * 2 + v.w * v.s - W) < 1e-6 && Math.abs(v.y * 2 + v.h * v.s - H) < 1e-6, `${W}×${H}: не по центру`);
  }
});
test('virtual: из двух поддерживаемых видов берётся тот, где экран крупнее', () => {
  /* 500×250: вертикальный вид дал бы масштаб 250/484, вид на боку — 500/568 по ширине и 250/282 по высоте */
  const v = PURE.virtual(500, 250, true);
  assert.ok(v.w >= 568 && v.h >= 282);
  assert.ok(Math.abs(v.s - Math.min(500 / v.w, 250 / v.h)) < 1e-12);
  assert.ok(v.s > .87);
  const p = PURE.virtual(250, 500, true);
  assert.equal(p.w, 320); assert.ok(p.h >= 484 && p.s > .78);
});
test('virtual: нулевое, отрицательное и нечисловое окно не дают NaN и бесконечности', () => {
  for (const [W, H] of [[0, 0], [0, 500], [500, 0], [-5, 300], [NaN, 300], [300, Infinity], [undefined, undefined]]) {
    const v = PURE.virtual(W, H, true);
    for (const k of ['w', 'h', 's', 'x', 'y']) assert.ok(Number.isFinite(v[k]), `${W}×${H}: ${k} = ${v[k]}`);
    assert.ok(v.s > 0 && v.w >= 0 && v.h >= 0);
  }
});
test('virtual: все малые окна от 1×1 до 700×600 — результат поддерживается и помещается', () => {
  for (const phone of [true, false]) for (let W = 1; W <= 700; W += 7) for (let H = 1; H <= 600; H += 7) {
    const v = PURE.virtual(W, H, phone);
    if (PURE.supported(W, H, phone)) { assert.equal(v.s, 1); continue; }
    assert.ok(PURE.supported(v.w, v.h, phone) && v.s < 1 && v.w * v.s <= W + 1e-9 && v.h * v.s <= H + 1e-9, `${W}×${H}`);
    /* масштаб не меньше нужного: хотя бы одна сторона занята почти целиком */
    assert.ok(W - v.w * v.s < 1 || H - v.h * v.s < 1, `${W}×${H}: экран мельче, чем мог бы`);
  }
});

test('окно без площади заменяется наименьшим экраном: размеры не нулевые, масштаб обычный', () => {
  for (const [w, h] of [[0, 0], [0, 500], [500, 0], [0.4, 300], [NaN, 400], [-5, -5]]) {
    for (const phone of [true, false]) {
      const v = PURE.virtual(w, h, phone);
      assert.deepEqual(v, {w: 320, h: 484, s: 1, x: 0, y: 0}, `${w}×${h}`);
      assert.ok(PURE.supported(v.w, v.h, phone));
    }
  }
});
