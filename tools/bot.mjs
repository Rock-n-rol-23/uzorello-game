/* Программа-игрок: играет расклады каждого силуэта в каждой форме и пишет отчёт docs/bot-report.md.
   Запуск: npm run bot (или node tools/bot.mjs [сколько раскладов на строку, по умолчанию 500]).
   Игрок А снимает случайную пару, пока пары есть; полкой не пользуется.
   Игрок Б играет так же, а когда пар нет, откладывает на полку случайную свободную плитку.
   Оба не думают: отчёт показывает, насколько расклады прощают игру наугад, а не то, разбираются ли они (это гарантирует генератор). */
import {writeFileSync, mkdirSync} from 'node:fs';
import {execSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {PURE} from '../tests/pure.mjs';

const N = Number.isInteger(+process.argv[2]) && +process.argv[2] > 0 ? +process.argv[2] : 500;
const root = fileURLToPath(new URL('..', import.meta.url));
const pick = (r, list) => list[Math.floor(r() * list.length)];

/* одна партия; shelf — можно ли пользоваться полкой. Возвращает {cleared, shelved} */
function play(deal, seed, shelf) {
  const r = PURE.rng(seed);
  let st = PURE.start(deal);
  for (;;) {
    if (PURE.cleared(st)) return {cleared: true, shelved: st.shelved};
    const p = PURE.pairs(st);
    if (p.length) { const [a, b] = pick(r, p); st = PURE.pair(st, a, b); continue; }
    if (!shelf || st.shelf.length >= st.cap) return {cleared: false, shelved: st.shelved};
    const free = [];
    for (let i = 0; i < st.tiles.length; i++) if (!st.gone[i] && PURE.free(st.tiles, st.gone, i)) free.push(i);
    if (!free.length) return {cleared: false, shelved: st.shelved};
    st = PURE.shelve(st, pick(r, free));
  }
}

const rows = [];
PURE.SILHOUETTES.forEach((sil, i) => {
  if (!sil.base || i > 5) return;                        /* прежняя схема уровней; карту 2.0 оценивает tools/build-map.mjs */
  const kinds = Math.min(24, Math.max(3, Math.floor(PURE.parse(sil.base).length / 4)));   /* как в PURE.level */
  for (const form of ['base', 'tall']) {
    if (!sil[form]) continue;
    const pos = PURE.parse(sil[form]);
    let a = 0, b = 0, shelved = 0, dealt = 0;
    for (let k = 0; k < N; k++) {
      const deal = PURE.deal(pos, kinds, PURE.hashStr(`bot:${i}:${form}:${k}`), form);
      if (!deal) continue;
      dealt++;
      if (play(deal, PURE.hashStr(`a:${i}:${form}:${k}`), false).cleared) a++;
      const rb = play(deal, PURE.hashStr(`b:${i}:${form}:${k}`), true);
      if (rb.cleared) b++;
      shelved += rb.shelved;
    }
    rows.push({name: sil.name, form: form === 'base' ? 'общая' : 'высокая', tiles: pos.length, kinds, dealt, a, b, shelved});
  }
});

const pct = (x, n) => (n ? (100 * x / n).toFixed(1).replace('.', ',') + '%' : '—');
const sh = cmd => { try { return execSync(cmd, {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim(); } catch (e) { return ''; } };
const commit = sh('git rev-parse --short HEAD') || 'нет', dirty = sh('git status --porcelain -- index.html') ? ' (index.html изменён после коммита)' : '';
const date = new Date().toISOString().slice(0, 10);
const lines = [
  '# Отчёт программы-игрока',
  '',
  `Дата: ${date}. Коммит: ${commit}${dirty}. Раскладов на строку: ${N}.`,
  '',
  'Игрок А снимает случайную пару, пока пары есть, и полкой не пользуется. Игрок Б делает то же, а когда пар нет, откладывает на полку случайную свободную плитку (полка на два места). Оба играют наугад: числа показывают, насколько расклад прощает бездумную игру. Разбираемость каждого расклада гарантирует генератор и проверяют тесты.',
  '',
  '| Силуэт | Форма | Плиток | Рисунков | Раздано | А разобрал | Б разобрал | Б откладывал в среднем |',
  '|---|---|---:|---:|---:|---:|---:|---:|',
  ...rows.map(r => `| ${r.name} | ${r.form} | ${r.tiles} | ${r.kinds} | ${r.dealt} | ${pct(r.a, r.dealt)} | ${pct(r.b, r.dealt)} | ${r.dealt ? (r.shelved / r.dealt).toFixed(2).replace('.', ',') : '—'} |`),
  '',
];
const text = lines.join('\n');
mkdirSync(root + 'docs', {recursive: true});
writeFileSync(root + 'docs/bot-report.md', text);
console.log(text);
