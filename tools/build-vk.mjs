/* Сборка «Узорелло» для «VK Игр»: npm run build:vk
   node tools/build-vk.mjs          → dist/vk/ и архив dist/uzorello-vk.zip (index.html, ws/*.webp, icon-192.png)
   node tools/build-vk.mjs --dev    → ещё dist/vk-dev/ с макетом VK Bridge (tools/mock-vk.js) и служебными ручками для проверки в браузере
   --iap        включить покупку «без рекламы между раскладами» (товар noAds должен быть заведён в кабинете VK вместе с сервером уведомлений)
   В страницу встраиваются библиотека VK Bridge 3.1.0 (tools/vendor, пакет @vkontakte/vk-bridge из npm, лицензия MIT — tools/vendor/vk-bridge-LICENSE)
   и переходник tools/sdk-vk.js: внешних запросов у игры нет. Счётчика в сборке для VK нет. Что вырезается — см. tools/build-lib.mjs */
import {outRoot, flags, buildId, platformPage, putDir, zipDir, read} from './build-lib.mjs';
import {rmSync} from 'node:fs';
import {createHash} from 'node:crypto';

const f = flags();
if (f.ym) { console.error('сборка остановлена: счётчик (--ym) в сборке для VK не подключается'); process.exit(2); }
/* библиотека лежит в репозитории как есть; сумма не даёт незаметно подменить файл */
const BRIDGE = 'tools/vendor/vk-bridge-3.1.0.min.js', BRIDGE_SHA = '715c31f8794386a5701786e67a3d9d244890ac43e34e7a16a871b0eaf3d01f97';
const bridge = read(BRIDGE), shim = read('tools/sdk-vk.js').replace(/[ \t]*\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n+/g, '\n').replace(/^\n+/, '');
if (createHash('sha256').update(bridge).digest('hex') !== BRIDGE_SHA) throw new Error(BRIDGE + ': сумма файла не совпала');
for (const [name, text] of [[BRIDGE, bridge], ['tools/sdk-vk.js', shim]]) if (/<\/script/i.test(text)) throw new Error(name + ': внутри есть </script>, встраивать нельзя');
try { new Function(shim); } catch (e) { throw new Error('tools/sdk-vk.js без комментариев не разбирается: ' + e.message); }

const src = read('index.html'), o = {build: buildId(), stamp: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), iap: f.iap, vkItems: f.iap ? [{id: 'noAds', price: ''}] : null};
const page = platformPage(src, '<script>' + bridge + '</script>\n<script>' + shim + '</script>', o);

for (const p of ['dist/vk', 'dist/vk-dev', 'dist/uzorello-vk.zip']) rmSync(outRoot() + p, {recursive: true, force: true});
const n = putDir('dist/vk', page);
const list = zipDir('dist/vk', 'dist/uzorello-vk.zip');
if (f.dev) putDir('dist/vk-dev', platformPage(src, '<script src="mock-vk.js"></script>\n<script src="sdk-vk.js"></script>', {...o, dev: true}), {'mock-vk.js': 'tools/mock-vk.js', 'sdk-vk.js': 'tools/sdk-vk.js'});
console.log(`собрано: dist/uzorello-vk.zip (${list.length} файлов: index.html, icon-192.png, ws/ — ${n} иллюстраций), сборка ${o.build}` + (f.dev ? '; dist/vk-dev/ с макетом VK Bridge' : ''));
