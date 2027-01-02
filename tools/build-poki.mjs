import {outRoot, flags, buildId, platformPage, putDir, zipDir, read} from './build-lib.mjs';
import {rmSync} from 'node:fs';

const f = flags();
if (f.ym) { console.error('сборка остановлена: счётчик (--ym) в сборке для Poki не подключается'); process.exit(2); }
if (f.iap) { console.error('сборка остановлена: покупки (--iap) в сборке для Poki не подключаются'); process.exit(2); }
if (f.basic) { console.error('сборка остановлена: ключ --basic только для CrazyGames'); process.exit(2); }
const SDK_URL = 'https://game-cdn.poki.com/scripts/v2/poki-sdk.js';
const SDK = '<script src="' + SDK_URL + '"></script>';
const shim = read('tools/sdk-poki.js').replace(/[ \t]*\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n+/g, '\n').replace(/^\n+/, '');
if (/<\/script/i.test(shim)) throw new Error('tools/sdk-poki.js: внутри есть </script>, встраивать нельзя');
try { new Function(shim); } catch (e) { throw new Error('tools/sdk-poki.js без комментариев не разбирается: ' + e.message); }

const src = read('index.html'), o = {build: buildId(), stamp: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), sdk: [SDK_URL, 'https://game-cdn.poki.com/']};
const page = platformPage(src, SDK + '\n<script>' + shim + '</script>', o);

for (const p of ['dist/poki', 'dist/poki-dev', 'dist/uzorello-poki.zip']) rmSync(outRoot() + p, {recursive: true, force: true});
const n = putDir('dist/poki', page);
const list = zipDir('dist/poki', 'dist/uzorello-poki.zip');
if (f.dev) putDir('dist/poki-dev', platformPage(src, '<script src="mock-poki.js"></script>\n<script src="sdk-poki.js"></script>', {...o, dev: true, sdk: []}), {'mock-poki.js': 'tools/mock-poki.js', 'sdk-poki.js': 'tools/sdk-poki.js'});
console.log(`собрано: dist/uzorello-poki.zip (${list.length} файлов: index.html, icon-192.png, ws/ — ${n} иллюстраций), сборка ${o.build}` + (f.dev ? '; dist/poki-dev/ с макетом SDK' : ''));
