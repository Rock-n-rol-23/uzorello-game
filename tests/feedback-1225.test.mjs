/* Обратная связь 25.12.2026: что из неё закреплено тестами расчётной части. Экранная часть — сценарии lesson3, serhead, cover и nextframes в tools/e2e.py */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PURE as P} from './pure.mjs';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('название: игра называется «Узорелло», прежнего названия в странице и в описании выкладки нет', () => {
  assert.equal(page.match(/<title>([^<]*)<\/title>/)[1], 'Узорелло — найди пару');
  assert.ok(!/израз/i.test(page), 'прежнее название в странице игры');
  const deploy = readFileSync(new URL('../tools/deploy-pages.mjs', import.meta.url), 'utf8');
  assert.match(deploy, /const NAME = 'Узорелло — найди пару'/);
  /* в описании публичного репозитория (README) — только NAME и TEXT; адрес …/izraztsy/ остаётся прежним намеренно */
  assert.ok(!/израз/i.test(deploy.match(/const TEXT = [^\n]*/)[0]), 'прежнее название в описании выкладки');
});

test('учебные расклады: правило о трёх звёздах на №1 и №2 сказано в «Как играть» и на карточке, на двух языках', () => {
  assert.match(P.TXT.ru.how8v4, /На №1 и №2 три звезды за любую победу/);
  assert.match(P.TXT.en.how8v4, /On deals 1 and 2 any win gives three stars/);
  assert.match(P.TXT.ru.how8v4, /одной краски \(цвета рисунка\) подряд/);
  assert.match(P.TXT.ru.how8v4, /Бонусы — после победы/);
  /* текст правила короткий намеренно: в окне 320×484 все восемь правил обязаны уместиться на двух страницах карточки */
  assert.ok(P.TXT.ru.how8v4.length <= 260 && P.TXT.en.how8v4.length <= 290, 'правило о звёздах и счёте длиннее, чем помещается в низком окне');
  for (const l of ['ru', 'en']) assert.ok(P.TXT[l].lessonStars.length > 20, l);
  /* само правило §6.1: любая обычная победа на №1 и №2 — три звезды, с №3 подсказка оставляет одну */
  for (const n of [1, 2]) assert.equal(P.score({rv: 4, n, pairs: 6, ser: 1, h: 2, s: 1, f: 1, r: 3, ms: 90000}).stars, 3);
  assert.equal(P.score({rv: 4, n: 3, pairs: 18, ser: 1, h: 1, s: 0, f: 0, r: 0, ms: 90000}).stars, 1);
});

test('счёт: итог складывается из строк, которые показывает карточка, и не меньше счёта на поле', () => {
  for (const q of [{n: 1, pairs: 6, ser: 1, h: 1, s: 1, f: 0, ms: 60000}, {n: 1, pairs: 6, ser: 2, h: 0, s: 0, f: 0, ms: 3000}, {n: 8, pairs: 36, ser: 4, h: 1, s: 0, f: 0, ms: 3000}, {n: 10, pairs: 36, ser: 7, h: 0, s: 3, f: 1, ms: 500000, cls: 2}]) {
    const r = P.score({rv: 4, ...q}), raw = r.base + r.series + r.hint + r.shelf + r.mix + r.pace, field = 10 * (q.pairs + q.ser);
    assert.equal(r.total, Math.round(raw * r.k), JSON.stringify(q));
    assert.ok(r.total >= field, 'итог меньше счёта на поле: ' + JSON.stringify(q));
  }
  /* пример из обратной связи: №1, шесть пар, одна пара в серии, была подсказка и полка — на поле 70, на карточке 76 (+6 за игру без перемешивания) */
  const fb = P.score({rv: 4, n: 1, pairs: 6, ser: 1, h: 1, s: 1, f: 0, ms: 60000});
  assert.deepEqual([fb.base + fb.series, fb.hint, fb.shelf, fb.mix, fb.pace, fb.total], [70, 0, 0, 6, 0, 76]);
});
