/* Общее для сборок площадок (tools/build-yandex.mjs, tools/build-vk.mjs). Исходный index.html не меняется.
   Сборка площадки — это страница игры, из которой вырезано всё, что ходит в сеть мимо площадки:
   - блоки web: файл выключателей offers.json, отправка событий на свой сервер и загрузка файла рейтинга rate.js;
   - блоки debug: служебные ручки для проверок (остаются только в сборке с макетом, --dev);
   - блок ym: загрузка счётчика. Остаётся, только если сборке дан номер счётчика (--ym=НОМЕР);
   - все комментарии и отступы строк.
   Самообновления страницы для сети (tools/stamp.mjs) в сборках площадок нет: площадка сама раздаёт новую версию.
   Рядом со страницей в архив идут иллюстрации мастерской ws/*.webp (грузятся по мере надобности) и значок icon-192.png. */
import {readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync, readdirSync, existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {LEAK, ADS_OK} from './stamp.mjs';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const NAME = 'Узорелло — найди пару';
export function outRoot() {
  const v = process.env.UZORELLO_BUILD_ROOT;
  if (!v) return root;
  return /[\\/]$/.test(v) ? v : v + '/';
}
const block = name => new RegExp('\\/\\*<' + name + '>\\*\\/[\\s\\S]*?\\/\\*<\\/' + name + '>\\*\\/', 'g');
/* ключи сборки: --dev — ещё и папка с макетом площадки; --iap — включить покупку «без рекламы между раскладами»; --ym=НОМЕР — счётчик */
export function flags(argv = process.argv.slice(2)) {
  const bad = argv.filter(a => !/^--(dev|iap|basic|ym=\d{1,12})$/.test(a));
  if (bad.length) { console.error('сборка остановлена: непонятные параметры ' + bad.join(' ')); process.exit(2); }
  const ym = argv.find(a => a.startsWith('--ym='));
  return {dev: argv.includes('--dev'), iap: argv.includes('--iap'), basic: argv.includes('--basic'), ym: ym ? ym.slice(5) : ''};
}
/* номер сборки для «Настроек»: короткий номер коммита; вне репозитория — dev */
export function buildId() {
  try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim() || 'dev'; } catch (e) { return 'dev'; }
}
/* чего в странице площадки быть не должно: своих сетевых запросов, самообновления, служебных ручек и внешних адресов.
   Единственный адрес в коде игры — пространство имён SVG (это не запрос); адрес счётчика допустим, только когда счётчик включён ключом */
export function forbid(page, {dev = false, ym = '', sdk = []} = {}) {
  const found = [];
  for (const [re, what] of [[/offers\.json/, 'файл выключателей offers.json'], [/rate\.js/, 'файл рейтинга rate.js'], [/build-check/, 'самообновление страницы'],
    [/\bfetch\s*\(/, 'сетевой запрос fetch'], [/XMLHttpRequest|sendBeacon|WebSocket|EventSource/, 'сетевой запрос'], [/<\/?(web|pf|ym)>/, 'неразобранный блок сборки']]) if (re.test(page)) found.push(what);
  if (!dev && /__tiles|<\/?debug>/.test(page)) found.push('служебные ручки для проверок');
  if (!dev && /\/\*|<!--/.test(page)) found.push('комментарии');
  /* те же слова, по которым проверяется страница для сети: служебные заметки и прежнее имя игры в текст игры попасть не должны */
  const leak = dev ? null : page.replace(ADS_OK, '').match(LEAK);
  if (leak) found.push('служебный текст: «' + leak[0].trim().slice(0, 80) + '»');
  const allow = u => u === 'http://www.w3.org/2000/svg' || (ym && u === 'https://mc.yandex.ru/metrika/tag.js') || sdk.some(p => u === p || u.startsWith(p));
  const urls = (page.match(/https?:\/\/[^\s'"`)<]+/g) || []).filter(u => !allow(u));
  if (urls.length) found.push('внешние адреса: ' + [...new Set(urls)].join(', '));
  if (found.length) throw new Error('в сборку площадки попало лишнее: ' + found.join('; '));
  return page;
}
/* страница площадки из исходной. head — что вставить сразу после meta viewport (подключение SDK); o.dev оставляет служебные ручки */
export function platformPage(src, head, o = {}) {
  const viewport = /(<meta name="viewport"[^>]*>)/;
  if (!viewport.test(src)) throw new Error('в index.html нет строки с meta viewport: некуда вставить SDK');
  if (!/<title>[^<]*<\/title>[\s\S]*<style>/.test(src)) throw new Error('в index.html нет заголовка: некуда вписать отметку сборки');
  for (const name of ['web', 'debug', 'pf', 'ym']) if (!block(name).test(src)) throw new Error('в index.html нет блока ' + name);
  let page = src.replace(block('web'), '');
  if (!o.ym) page = page.replace(block('ym'), '');
  if (!o.dev) page = page.replace(block('debug'), '');
  /* комментарии и отступы: в коде игры «/*» встречается только в начале комментария, строк с продолжением на следующей строке нет (tests/stamp.test.mjs) */
  page = page.replace(/[ \t]*\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n+/g, '\n').replace(/\n[ \t]+/g, '\n');
  forbid(page, o);
  const set = [o.iap ? 'window.UZORELLO_IAP=true;' : '', o.ym ? 'window.UZORELLO_YM_ID=' + Number(o.ym) + ';' : '', o.vkItems ? 'window.UZORELLO_VK_ITEMS=' + JSON.stringify(o.vkItems) + ';' : '', o.ads === false ? 'window.UZORELLO_ADS=false;' : ''].join('');
  const meta = `\n<meta name="tiles-build" content="${o.build || 'dev'} ${o.stamp || ''}">\n<meta name="theme-color" content="#1F4034">\n<link rel="apple-touch-icon" href="icon-192.png">`;
  /* вставка функцией: в коде библиотек встречаются знаки «$», которые строка замены поняла бы по-своему */
  return page.replace('</title>', () => '</title>' + meta).replace(viewport, m => m + '\n' + (set ? '<script>' + set + '</script>\n' : '') + head);
}
/* папка сборки: страница, иллюстрации мастерской и значок. Имена файлов — только латиница, цифры, точка, дефис и подчёркивание (правило площадок) */
export function putDir(dir, page, extra = {}) {
  const dest = outRoot();
  rmSync(dest + dir, {recursive: true, force: true});
  mkdirSync(dest + dir + '/ws', {recursive: true});
  writeFileSync(dest + dir + '/index.html', page);
  const ws = readdirSync(root + 'ws').filter(f => /\.webp$/.test(f));
  for (const f of ws) { if (!/^[a-zA-Z0-9._-]+$/.test(f)) throw new Error('ws/' + f + ': в имени файла допустимы только латиница, цифры, точка, дефис и подчёркивание'); copyFileSync(root + 'ws/' + f, dest + dir + '/ws/' + f); }
  if (!existsSync(root + 'tools/share/icon-192.png')) throw new Error('нет значка tools/share/icon-192.png');
  copyFileSync(root + 'tools/share/icon-192.png', dest + dir + '/icon-192.png');
  for (const [name, from] of Object.entries(extra)) copyFileSync(root + from, dest + dir + '/' + name);
  return ws.length;
}
/* архив для площадки: index.html в корне, рядом ws/ и значок; -X — без служебных полей macOS */
export function zipDir(dir, zip) {
  const dest = outRoot();
  rmSync(dest + zip, {force: true});
  execFileSync('zip', ['-X', '-q', '-r', dest + zip, 'index.html', 'icon-192.png', 'ws'], {cwd: dest + dir});
  return execFileSync('unzip', ['-Z1', dest + zip], {encoding: 'utf8'}).trim().split('\n');
}
export const read = f => readFileSync(root + f, 'utf8');
