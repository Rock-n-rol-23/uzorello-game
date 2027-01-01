import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stampPage, ADS_OK} from '../tools/stamp.mjs';
import {PURE} from './pure.mjs';

const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const o = {sha: 'abc1234', stamp: '2026-12-22T15:00:00Z', url: 'https://example.test/x/', title: 'Узорелло — найди пару', text: 'Текст'};
test('выкладка: отладки нет, отметка сборки и превью есть, исходный код игры цел', () => {
  const p = stampPage(src, o);
  assert.ok(!/__tiles|debug>/.test(p));
  assert.match(p, /<meta name="tiles-build" content="abc1234 /); assert.match(p, /og:image" content="https:\/\/example\.test\/x\/share\.jpg"/);
  assert.equal(p.split('</body>').length, 2);
  /* честные слова для игрока о видео за помощь (ADS_OK) в странице есть; всё остальное с этим корнем — служебная заметка */
  assert.ok(!/\/\*|<!--|план \d|реклам|Яндекс|израз[ец]/i.test(p.replace(ADS_OK, '')), 'комментарии не попадают в публичную страницу');
});
test('выкладка: все скрипты страницы разбираются', () => {
  for (const m of stampPage(src, o).matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Function(m[1]));
});
test('выкладка: отступы строк убираются, и это ничего не меняет — строк, продолжающихся на следующей строке, в коде нет', () => {
  const p = stampPage(src, o);
  assert.ok(!/\n[ \t]/.test(p), 'в выложенной странице остались отступы');
  /* шаблонная строка или строка в кавычках, перенесённая на другую строку, потеряла бы отступ внутри себя: таких нет ни в странице, ни в файле рейтинга */
  const debugless = src.replace(/\/\*<debug>\*\/[\s\S]*?\/\*<\/debug>\*\//g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [name, text] of [['index.html', debugless], ['rate.js', readFileSync(new URL('../rate.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]]) text.split('\n').forEach((line, i) => {
    assert.ok(((line.match(/(?<!\\)`/g) || []).length) % 2 === 0, name + ': шаблонная строка переходит на другую строку, строка ' + (i + 1));
    assert.ok(!/\\$/.test(line), name + ': перенос строки внутри кавычек, строка ' + (i + 1));
  });
  assert.equal(/<pre|<textarea[^>]*>[^<]/.test(p.replace(/<script>[\s\S]*?<\/script>/g, '')), false, 'в разметке страницы есть текст, где отступы значимы');
});
test('выкладка: страница без title не принимается', () => { assert.throws(() => stampPage('<body></body>', o)); });
test('выкладка: без комментариев правила работают так же', () => {
  const pure = new Function(stampPage(src, o).match(/const PURE = [\s\S]*?\n\}\)\(\);(?=\nlet PF = \{)/)[0] + '; return PURE;')();
  /* страница для сети отличается от исходной только тем, что нужно одним сборкам площадок: правилами показов и облачной записи и их текстами */
  const PF_ONLY = ['AD_GAP', 'AD_AFTER_REWARD', 'AD_FREE_LEVELS', 'adGate', 'adNeed', 'CLOUD_V', 'cloudPack', 'cloudRead', 'helpUsed', 'helpAdd', 'helpDone'];
  assert.deepEqual(Object.keys(pure), Object.keys(PURE).filter(k => !PF_ONLY.includes(k))); assert.deepEqual(Object.keys(PURE).filter(k => !(k in pure)), PF_ONLY);
  const pfText = src.match(/Object\.assign\(TXT\.ru, \{([^\n]*)\}\);\n/)[1], gone = l => Object.keys(PURE.TXT[l]).filter(k => !(k in pure.TXT[l]));
  for (const l of ['ru', 'en', 'pt']) { for (const k in pure.TXT[l]) assert.deepEqual(pure.TXT[l][k], PURE.TXT[l][k], l + '.' + k); for (const k of gone(l)) assert.ok(pfText.includes(k + ': ') || src.includes(k + ':'), 'из страницы для сети пропал текст ' + l + '.' + k); }
  assert.deepEqual(gone('ru'), gone('en')); assert.deepEqual(gone('ru'), gone('pt')); assert.ok(gone('ru').length >= 10 && !gone('ru').includes('setLang') && !gone('ru').includes('shelf2') && !gone('ru').includes('setBuy') && !gone('ru').includes('cloudOn'), 'язык, подсказка о полке и тексты настроек остаются в странице для сети');
  for (let n = 1; n <= 12; n++) for (const f of ['base', 'tall']) {
    const a = PURE.start(PURE.dealLevel(n, f)), b = pure.start(pure.dealLevel(n, f));
    assert.deepEqual(b, a); assert.deepEqual(pure.solve(b, 3000), PURE.solve(a, 3000));
  }
  for (const [w, h] of [[375, 812], [812, 375], [1280, 720], [320, 484]]) assert.deepEqual(pure.fit(w, h), PURE.fit(w, h));
});

test('выкладка: честный текст про рекламу проходит, служебная заметка о ней — нет', () => {
  const page = (line) => src.replace("const FLAGS = {", "const ADS_NOTE = '" + line + "';\nconst FLAGS = {");
  for (const ok of ['Смотреть рекламу', 'Посмотреть рекламу и открыть бонус', 'Играть без рекламы', 'Бонус откроется после рекламы']) assert.doesNotThrow(() => stampPage(page(ok), o), ok);
  for (const bad of ['рекламный блок площадки', 'план показа рекламы на этапе 5', 'рекламная сеть', 'доход от рекламы']) assert.throws(() => stampPage(page(bad), o), /попало лишнее/, bad);
});
