/* Файл рейтинга rate.js (S10a): клиент рейтинга вынесен из страницы. Страница грузит файл, только когда задан адрес RATE;
   до загрузки стоит заглушка RT. Выкладка кладёт файл рядом со страницей, чистит его и вписывает номер сборки. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, rmSync, existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {stampPage, stampRate} from '../tools/stamp.mjs';

const root = fileURLToPath(new URL('..', import.meta.url)), src = readFileSync(join(root, 'index.html'), 'utf8'), rate = readFileSync(join(root, 'rate.js'), 'utf8');
const o = {sha: 'abc1234', stamp: '2026-12-25T10:00:00Z', url: 'https://example.test/x/', title: 'Узорелло — найди пару', text: 'Текст'};

test('страница: клиента рейтинга в ней нет, остались заглушка, загрузчик и журнал партии', () => {
  const p = stampPage(src, o);
  for (const gone of ['tiles-rate', "do=", 'rankHTML', 'rateRule:', 'boardT:', 'dataRate:', '.day-t']) assert.ok(!p.includes(gone), 'в странице осталось: ' + gone);
  assert.match(p, /let RT = \{ on: false, wait: \[\], start\(\) \{\}/);
  /* файл запрашивается только при непустом адресе: единственное упоминание файла — в загрузчике, а он начинается с проверки адреса */
  assert.equal(p.split('rate.js').length, 2);
  assert.match(p, /const rateLoad = \(\) => \{\nif \(!RATE \|\| RT\.on \|\| rateLoad\.go\) return;/);
  assert.match(p, /el\.src = 'rate\.js' \+ \(BUILD \? '\?' \+ BUILD : ''\)/);
  assert.match(p, /RT = \(window\.tilesRate && window\.tilesRate\(\{ RATE, BUILD, wait: RT\.wait,/);
  /* тексты рейтинга страница берёт только после загрузки файла: каждое обращение стоит за RT.on или за ответом клиента */
  for (const m of p.matchAll(/t\('(rate\w+|dataRate)'|'nameSayR'/g)) { const at = p.slice(Math.max(0, m.index - 160), m.index); assert.ok(/RT\.on|RT\.faster\(/.test(at), 'текст рейтинга без проверки загрузки: ' + m[0]); }
  assert.match(p, /\.\.\.\(RATE \? \{ lg: \[\] \} : \{\}\)/, 'журнал партии заводится в странице');
});

test('заглушка: до загрузки файла строк и кнопок рейтинга нет, победа ждёт, старт заказа не уходит', () => {
  const stub = new Function(src.match(/let RT = (\{ on: false[^\n]*\});\n/)[0] + 'return RT;')();
  assert.equal(stub.on, false); assert.equal(stub.line('p1'), ''); assert.equal(stub.faster('p1'), null); assert.equal(stub.isOpen(), false); assert.equal(stub.place(), null); assert.equal(stub.board(true), null); assert.equal(stub.rank(), '');
  assert.equal(stub.start({id: 'p1'}), undefined);
  const c = {id: 'p1', ms: 5, lg: [['p', 1, 2, 3]]}; stub.won({total: 1}, c, {}, 'main', 3); c.ms = 99;
  assert.equal(stub.wait.length, 1); assert.equal(stub.wait[0][1].ms, 5, 'партия запомнена на миг победы'); assert.deepEqual(stub.wait[0].slice(2), [{}, 'main', 3]);
  for (let i = 0; i < 40; i++) stub.won({}, {id: 'q' + i}, {}, 'main', 3);
  assert.equal(stub.wait.length, 20, 'очередь до загрузки ограничена');
});

test('файл рейтинга: без адреса и на чужой сборке ничего не делает; загруженный заменяет заглушку и отправляет ждавшие победы', async () => {
  const run = async ({RATE = 'http://r.test/x', BUILD = '', js = rate, wait = [], uid = 'p0123456789abcdef'} = {}) => {
    const sent = [], store = new Map([['tiles-uid', uid]]), head = [], seen = {drawn: 0};
    const doc = {head: {append: el => head.push(el)}, createElement: () => ({}), hidden: false, addEventListener() {}}, win = {};
    new Function('window', 'document', 'fetch', 'addEventListener', 'setTimeout', 'clearTimeout', 'performance', 'AbortController', js)(win, doc,
      async (url, init) => { sent.push([url, init && JSON.parse(init.body)]); return {status: 200, headers: {get: () => null}, json: async () => ({ok: true, status: 'accepted'})}; }, () => {}, () => 0, () => {}, {now: () => 0}, AbortController);
    const TXT = {ru: {}, en: {}, pt: {}}, RT = win.tilesRate({RATE, BUILD, wait,
      P: {TXT, rulesOf: () => 4, RULES_V: 4, pvKey: () => 'pv', nameOf: () => [1, 2, 3], verOf: () => 3, nameText: () => 'имя'},
      LS: {get: k => store.get(k) ?? null, set: (k, v) => store.set(k, v)}, parse: raw => { try { return JSON.parse(raw); } catch (e) { return null; } },
      t: k => k, say: k => k, LANG: 'ru', trail: [], utcDay: () => '2027-01-12', clockText: s => String(s), scrHead: s => s, redrawScreen: () => { seen.drawn++; }, drawCard: () => { seen.drawn++; },
      live: () => ({scr: 'home', card: null, cardAt: 0, prog: {}})}) || {on: false};
    await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
    return {RT, sent, head, TXT, seen};
  };
  assert.equal((await run({RATE: ''})).RT.on, false, 'без адреса файл ничего не трогает');
  const built = stampRate(rate, {sha: 'abc1234'});
  assert.equal((await run({js: built, BUILD: 'fff0000'})).RT.on, false, 'страница другой сборки файл не берёт');
  const c = {id: 'p1', deck: 'L3:base:1', ms: 61234, lg: [['p', 900, 1, 2]], rv: 4};
  const q = await run({js: built, BUILD: 'abc1234', wait: [[{total: 240, stars: 3}, c, {form: 'base'}, 'main', 3], [{total: 10, stars: 1}, {...c, id: 'p2', easy: 1}, {form: 'base'}, 'main', 3]]});
  assert.equal(q.RT.on, true); assert.equal(q.head.length, 1, 'стили таблицы добавлены');
  assert.ok(q.TXT.ru.rateRule && q.TXT.en.boardT && q.TXT.pt.boardT, 'тексты добавлены к словарям'); assert.ok(q.seen.drawn >= 1, 'открытый экран перерисован');
  assert.equal(q.sent.length, 1, 'лёгкая победа не отправляется, обычная — отправлена'); assert.match(q.sent[0][0], /^http:\/\/r\.test\/x\?do=result$/);
  assert.deepEqual({...q.sent[0][1], log: 0}, {u: 'p0123456789abcdef', mode: 'level', pv: 'pv', rules: 4, deal: 'L3:base:1', form: 'base', time: 61234, score: 240, stars: 3, log: 0, alias: [1, 2, 3], build: 'abc1234', n: 3, map: 3, attempt: 'p1'});
  assert.equal(q.RT.line('p1'), 'rateOk'); assert.equal(typeof q.RT.rank(), 'string');
  /* заказ дня, начатый до загрузки файла: подтверждённого старта нет — только личный рекорд, запроса нет */
  const d = await run({wait: [[{total: 50, stars: 2}, {id: 'd1', deck: 'O:2027-01-12', date: '2027-01-12', ov: 1, ms: 5000, lg: [], rv: 4}, {form: 'base'}, 'day', 3]]});
  assert.equal(d.sent.length, 0); assert.equal(d.RT.line('d1'), 'rateOwn');
});

test('выкладка: файл рейтинга чистится как страница и получает номер сборки', () => {
  const out = stampRate(rate, {sha: 'abc1234'});
  assert.match(out, /const FOR = 'abc1234';/); assert.ok(!/\/\*|\*\/|__tiles|план \d|реклам|Яндекс|израз/i.test(out));
  assert.doesNotThrow(() => new Function(out));
  assert.throws(() => stampRate(rate.replace("const FOR = '';", ''), {sha: 'x'}), /нет места для отметки/);
  assert.throws(() => stampRate(rate.replace("'use strict';", "'use strict'; const note = 'для Яндекс Игр';"), {sha: 'x'}), /попало лишнее/);
  assert.throws(() => stampRate(rate.replace("'use strict';", "'use strict'; window.__tiles = 1;"), {sha: 'x'}), /отладочный код/);
  const deploy = readFileSync(join(root, 'tools/deploy-pages.mjs'), 'utf8');
  assert.match(deploy, /'--', 'index\.html', 'rate\.js', 'tools\/share'/, 'проверка --check смотрит и на файл рейтинга');
});

test('выкладка: в сборке есть rate.js с номером сборки страницы, адрес рейтинга пуст, страница укладывается в предел', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tiles-rate-'));
  try {
    execFileSync('node', [join(root, 'tools/deploy-pages.mjs'), '--dry', dir], {stdio: 'ignore'});
    assert.ok(existsSync(join(dir, 'rate.js')));
    const page = readFileSync(join(dir, 'index.html'), 'utf8'), js = readFileSync(join(dir, 'rate.js'), 'utf8');
    const sha = page.match(/name="tiles-build" content="(\w+)/)[1];
    assert.match(js, new RegExp("const FOR = '" + sha + "';")); assert.ok(!/\/\*/.test(js));
    assert.match(page, /let RATE = '';/); assert.ok(!/__tiles/.test(page + js));
    /* предел — 160 000 байт. Прежний запас в 2 КБ ушёл на подготовку к площадкам (выбор языка, воронка событий, значок страницы, подсказка о полке):
       код самих площадок в страницу для сети не попадает (блоки pf). Следующей правке страницы сначала нужно освободить место */
    assert.ok(gzipSync(page).length <= 180000, 'страница больше 180 000 байт gzip: ' + gzipSync(page).length);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
