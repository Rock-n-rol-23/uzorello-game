/* S10b: цветные торцы плиток (рисунки версии 4) и «Идеальный расклад» на любом номере. Вид торца в браузере проверяют сценарии edges и edgelearn
   и правило перебора окон; здесь — данные палитр и ритмов против образца художника art/edges.mjs и доказательство, что без полки разбирается каждый расклад. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PURE as P} from './pure.mjs';
import {TINT, FAM_INK, RHYTHM, FAM} from '../art/edges.mjs';

const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), sweep = readFileSync(new URL('../tools/frame-sweep.js', import.meta.url), 'utf8');

test('оттенки торца: в каждой палитре по 12 значений из art/edges.mjs — правая и нижняя грань на номере глазури семьи; «Печь» записана и в стилях страницы', () => {
  const at = n => P.THEME_VARS.indexOf(n);
  assert.deepEqual(Object.keys(TINT), Object.keys(P.THEMES)); for (let f = 0; f < 6; f++) assert.ok(P.say('ru', 'edge', {f}).startsWith(FAM[f] + ': '), 'семьи в образце идут в порядке игры');
  for (const k of Object.keys(TINT)) for (let f = 0; f < 6; f++) {
    assert.equal(P.THEMES[k][at('t-fe' + FAM_INK[f])], TINT[k].side[f], `${k}: правая грань, ${FAM[f]}`);
    assert.equal(P.THEMES[k][at('t-ff' + FAM_INK[f])], TINT[k].low[f], `${k}: нижняя грань, ${FAM[f]}`);
  }
  /* оттенки идут в «Яркие плитки»: имена начинаются с t- */
  for (let n = 1; n <= 6; n++) assert.ok(P.TILE_VARS.includes('t-fe' + n) && P.TILE_VARS.includes('t-ff' + n));
  const root = src.match(/\[data-theme="pech"\] \{[\s\S]*?\n\}/)[0];
  for (const n of P.THEME_VARS.slice(61)) assert.ok(root.includes(`--${n}: ${P.THEMES.pech[at(n)]};`), 'в стилях страницы нет ' + n);
  for (let n = 1; n <= 6; n++) assert.ok(src.includes(`.g${n} { --gl: var(--gl${n}); --gd: var(--gd${n}); --fe: var(--t-fe${n}); --ff: var(--t-ff${n}); }`), 'краска торца у семьи глазури ' + n);
});

test('ритм насечек: шесть семей, как в art/edges.mjs; рисуется только с версии 4, торец закрытой плитки затемнён на 0,12', () => {
  const notch = JSON.parse(src.match(/const NOTCH = (\[[^;]*\]);/)[1].replace(/(^|[^\d])\./g, '$10.'));
  assert.deepEqual(notch, RHYTHM); assert.deepEqual(src.match(/const FAM_INK = (\[[^\]]*\]);/)[1], JSON.stringify(FAM_INK).replace(/,/g, ', '));
  assert.equal(new Set(notch.map(r => r.filter(q => q[1] - q[0] <= .15).length + ':' + r.filter(q => q[1] - q[0] > .15).length)).size, 6, 'у каждой семьи свой ритм');
  const body = src.match(/function tileBody\([\s\S]*?\n\}/)[0];
  assert.ok(/if \(artV >= 4\) \{[\s\S]*class="t-fg"[\s\S]*class="t-fn"/.test(body)); assert.ok(body.indexOf('t-fn') < body.indexOf('class="t-dim"'), 'насечки лежат под затемнением торца');
  assert.ok(src.includes(".a4 .lock path.t-dim { opacity: .12; }") && src.includes("root.classList.toggle('a4', artV >= 4);"));
  assert.ok(src.includes(".a4 .t-side { fill: var(--fe, var(--t-side)); }") && src.includes(".a4 .t-side2 { fill: var(--ff, var(--t-side2)); }"));
});

test('версия 5 и ключ правил: новая партия — версия 5, версии 1–4 читаются как свои; сервер рейтинга знает a5 и прежние a4, a3', () => {
  assert.equal(P.ART_V, 5); assert.deepEqual([{av: 3}, {av: 4}, {av: 5}, {av: 6}].map(P.artOf), [3, 4, 5, 1]); assert.equal(P.pvKey(), 'r4g1m3o1a5');
  const reg = JSON.parse(readFileSync(new URL('../tools/receiver/yc/pure/registry.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(reg), ['r4g1m3o1a3', 'r4g1m3o1a4', 'r4g1m3o1a5']);
  for (const k of Object.keys(reg)) assert.ok(readFileSync(new URL(`../tools/receiver/yc/pure/${k}.mjs`, import.meta.url), 'utf8').includes(`KEY = "${k}"`), 'копия правил ' + k);
});

test('«Как играть» и подсказки: статья о торце и подписи шести образцов на двух языках, без запретного слова; образцы проверяет перебор окон', () => {
  for (const l of ['ru', 'en']) {
    assert.ok(P.TXT[l].how9T && P.TXT[l].how9 && P.TXT[l].how9.length <= 90, l);
    const names = [0, 1, 2, 3, 4, 5].map(f => P.say(l, 'edge', {f})); assert.equal(new Set(names).size, 6); for (const s of names) assert.ok(/^.+: .+$/.test(s));
    assert.ok(!/изразц/i.test(P.TXT[l].how9 + P.TXT[l].how9T + names.join()));
  }
  assert.equal(P.say('ru', 'edge', {f: 0}), 'Сад: одна насечка'); assert.equal(P.say('en', 'edge', {f: 5}), 'Sky and patterns: dashes');
  assert.ok(src.includes("n = V3 ? (artV >= 4 ? 9 : 8) : 7") && src.includes('class="how-e" role="img" aria-label='));
  assert.ok(sweep.includes("querySelectorAll('.how-e')") && sweep.includes('образцов торца на всех страницах'));
});

/* «Идеальный расклад» достижим на любом номере: раздача строится проигрыванием разборки пара за парой, и записанный порядок — решение без полки.
   Здесь оно проигрывается по правилам игры для каждого номера, формы и поля. Решатель с полкой на №10 и №13–15 выбирает путь через полку — это свойство
   решателя, а не расклада: условие идеала (без полки) остаётся единым для всех номеров */
const pairsOnly = n => {
  const L = P.mapLevel(n), out = [];
  for (const v of L.variants) {
    const parts = P.dealParts(n, v.form, {pool: P.poolAt(n)}), sub = P.CH_SUB ? P.CH_SUB[P.poolAt(n)] : null;
    assert.equal(parts.length, v.list.length);
    parts.forEach((q, i) => {
      const salt = /^m\d+:\d+:[a-z]+:\d+:\d+:(\d+)/.test(q.deck) ? RegExp.$1 : '', d = P.dealMap(v.list[i], v.form, salt);
      assert.deepEqual(q.faces, d.faces.map(f => (sub && f in sub ? sub[f] : f)), `№${n} ${v.form}: поле ${i + 1} — не раздача генератора`);
      let s = P.startPart(q, 2);
      for (const [a, b] of d.solution) {
        assert.ok(P.open(s, a) && P.open(s, b) && s.tiles[a].face === s.tiles[b].face, `№${n} ${v.form}: пара ${a}–${b} не снимается`);
        s = P.pair(s, a, b);
      }
      assert.ok(s.gone.every(Boolean) && !s.shelf.length && !s.shelved && !s.shuffles, `№${n} ${v.form}: поле ${i + 1} не разобрано`);
      out.push(q.deck);
    });
  }
  return out.length;
};
test('каждый расклад кампании №3–60 во всех формах и полях разбирается одними парами; так же устроены №61–120', () => {
  let ok = 0, fields = 0;
  for (let n = 3; n <= 60; n++) { fields += pairsOnly(n); ok++; }
  assert.equal(ok, 58); assert.ok(fields > 100, 'полей ' + fields);
  for (let n = 61; n <= 120; n++) pairsOnly(n);
});

test('идеальный расклад — одно условие на всех номерах: полка его снимает и на трудных №10 и №13–15, строка цели называет полку', () => {
  const w = (n, o = {}) => ({mode: 'main', n, pairs: 36, h: 0, f: 0, r: 0, s: 0, c: 0, ...o});
  for (const n of [3, 10, 13, 14, 15, 45, 60, 61]) {
    assert.equal(P.perfect(w(n)), true, '№' + n); assert.equal(P.perfect(w(n, {s: 1})), false, '№' + n); assert.equal(P.perfectMiss(w(n, {s: 1})), 'shelf'); assert.equal(P.perfectMiss(w(n, {c: 1})), 'slot');
  }
  /* решатель без полки (подсказка «без полки» ищет им же) находит разборку трудных номеров */
  for (const n of [10, 13, 14, 15]) for (const v of P.mapLevel(n).variants) for (const q of P.dealParts(n, v.form, {pool: P.poolAt(n)})) {
    const r = P.solve({...P.startPart(q, 2), cap: 0}, 400000); assert.equal(r.status, 'solved', `№${n} ${v.form}`); assert.ok(r.moves.every(m => m.t === 'pair'));
  }
});
