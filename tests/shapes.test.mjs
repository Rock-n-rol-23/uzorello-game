import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';

const n = L => PURE.parse(L).length;
test('силуэты: шесть, нужного размера, общая форма без нарушений', () => {
  assert.deepEqual(PURE.SILHOUETTES.map(s => (s.base ? n(s.base) : 0)), [12, 24, 36, 48, 60, 68, 48, 60, 60, 72, 72, 76, 80, 84, 0, 0, 0, 0, 0, 0]);
  for (const s of PURE.SILHOUETTES.filter(s => s.base)) assert.deepEqual(PURE.check(PURE.parse(s.base), 'base'), [], s.name);
});
test('силуэты: высокая форма только у двух больших, того же размера, без нарушений', () => {
  assert.deepEqual(PURE.SILHOUETTES.map(s => !!s.tall), PURE.SILHOUETTES.map((_, i) => i > 3));
  assert.deepEqual(PURE.SILHOUETTES.slice(14).map(s => n(s.tall)), [96, 108, 120, 132, 144, 144]);
  for (const s of PURE.SILHOUETTES.filter(s => s.tall)) {
    if (s.base) assert.equal(n(s.tall), n(s.base), s.name);
    assert.deepEqual(PURE.check(PURE.parse(s.tall), 'tall'), [], s.name);
    assert.ok(PURE.bounds(PURE.parse(s.tall)).h > 6.63, s.name + ': высокая форма должна быть выше общей');
  }
});
test('силуэты: генератор справляется на 1000 зёрен каждой формы', () => {
  for (const s of PURE.SILHOUETTES) for (const form of ['base', 'tall']) { if (!s[form]) continue;
    const pos = PURE.parse(s[form]), kinds = Math.min(24, Math.max(3, Math.floor(pos.length / 4)));
    for (let k = 0; k < 1000; k++) assert.ok(PURE.deal(pos, kinds, k, form), `${s.name} ${form} зерно ${k}`); }
});
test('level: первый уровень — малый силуэт, дальше по кругу, зерно по номеру', () => {
  assert.equal(PURE.level(1).sil, 0); assert.equal(PURE.level(2).sil, 1); assert.equal(PURE.level(7).sil, 1);
  assert.equal(PURE.level(3).seed, PURE.hashStr('level:3')); assert.equal(PURE.level(6).kinds, 17);
  assert.deepEqual([1, 4, 5, 6].map(PURE.hasTall), [false, false, true, true]);
});
test('dealLevel: в двух формах одни и те же пары; без высокой формы раздаётся общая', () => {
  const faces = d => d.tiles.map(t => t.face).sort((a, b) => a - b);
  for (const lv of [5, 6, 10, 11]) {
    const b = PURE.dealLevel(lv, 'base'), t = PURE.dealLevel(lv, 'tall');
    assert.equal(b.form, 'base'); assert.equal(t.form, 'tall'); assert.deepEqual(faces(b), faces(t), 'уровень ' + lv);
  }
  assert.equal(PURE.dealLevel(2, 'tall').form, 'base');
  assert.deepEqual(PURE.dealLevel(3, 'base'), PURE.dealLevel(3, 'base'));
});
test('dealLevel: уровни 1–60 раздаются в каждой своей форме', () => {
  for (let lv = 1; lv <= 60; lv++) for (const form of ['base', 'tall']) {
    const d = PURE.dealLevel(lv, form); assert.ok(d && d.tiles.length > 0, `уровень ${lv} ${form}`);
  }
});
test('силуэты: слоёв не больше пяти, строк и знаков в карте столько, сколько в сетке формы', () => {
  for (const s of PURE.SILHOUETTES) for (const form of ['base', 'tall']) { if (!s[form]) continue;
    assert.ok(s[form].length <= 5, s.name);
    for (const layer of s[form]) { assert.equal(layer.length, PURE.GRID[form].h, s.name); for (const line of layer) assert.match(line, /^[#.]{14}$/, s.name); }
  }
});
test('силуэты: симметричны слева направо, у обучающего два слоя', () => {
  for (const s of PURE.SILHOUETTES) for (const form of ['base', 'tall']) { if (!s[form]) continue;
    const pos = PURE.parse(s[form]), key = p => `${p.x},${p.y},${p.z}`, set = new Set(pos.map(key));
    for (const p of pos) assert.ok(set.has(key({...p, x: 12 - p.x})), `${s.name} ${form}: нет пары у ${key(p)}`);
  }
  assert.equal(PURE.SILHOUETTES[0].base.length, 2);
});
test('level и dealLevel: число рисунков по размеру силуэта, расклад уровня — по его номеру', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(l => PURE.level(l).kinds), [3, 6, 9, 12, 15, 17]);
  assert.equal(PURE.dealLevel(1, 'base').tiles.length, 12); assert.equal(PURE.dealLevel(6, 'tall').tiles.length, 68);
  assert.notDeepEqual(PURE.dealLevel(2, 'base').tiles.map(t => t.face), PURE.dealLevel(7, 'base').tiles.map(t => t.face));
});
