/* Сборка «Узорелло» для Яндекс Игр: npm run build:yandex
   node tools/build-yandex.mjs          → dist/yandex/ и архив dist/uzorello-yandex.zip (index.html, ws/*.webp, icon-192.png)
   node tools/build-yandex.mjs --dev    → ещё dist/yandex-dev/ с макетом SDK (tools/mock-sdk.js) и служебными ручками для проверки в браузере
   --iap        включить покупку «без рекламы между раскладами» (товар noAds должен быть заведён в кабинете площадки)
   --ym=НОМЕР   отправлять события воронки целями в счётчик с этим номером
   SDK площадки подключается строкой <script src="/sdk.js"></script>: этот адрес площадка отдаёт сама. Что вырезается — см. tools/build-lib.mjs */
import {outRoot, flags, buildId, platformPage, putDir, zipDir, read} from './build-lib.mjs';
import {rmSync} from 'node:fs';

const f = flags(), SDK = '<script src="/sdk.js"></script>';
const src = read('index.html'), o = {build: buildId(), stamp: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), iap: f.iap, ym: f.ym};
const page = platformPage(src, SDK, o);

/* убираются только свои прежние результаты: рядом в dist лежит сборка для другой площадки */
for (const p of ['dist/yandex', 'dist/yandex-dev', 'dist/uzorello-yandex.zip']) rmSync(outRoot() + p, {recursive: true, force: true});
const n = putDir('dist/yandex', page);
const list = zipDir('dist/yandex', 'dist/uzorello-yandex.zip');
if (f.dev) putDir('dist/yandex-dev', platformPage(src, SDK, {...o, dev: true}), {'sdk.js': 'tools/mock-sdk.js'});
console.log(`собрано: dist/uzorello-yandex.zip (${list.length} файлов: index.html, icon-192.png, ws/ — ${n} иллюстраций), сборка ${o.build}` + (f.dev ? '; dist/yandex-dev/ с макетом SDK' : ''));
