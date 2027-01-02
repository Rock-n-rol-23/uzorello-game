import {outRoot, flags, buildId, platformPage, putDir, zipDir, read} from './build-lib.mjs';
import {rmSync} from 'node:fs';

const f = flags();
if (f.ym) { console.error('сборка остановлена: счётчик (--ym) в сборке для CrazyGames не подключается'); process.exit(2); }
if (f.iap) { console.error('сборка остановлена: покупки (--iap) в сборке для CrazyGames не подключаются'); process.exit(2); }
const SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
const SDK = '<script async src="' + SDK_URL + '" onerror="window.__cgFail=true"></script>';
const shim = read('tools/sdk-cg.js').replace(/[ \t]*\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n+/g, '\n').replace(/^\n+/, '');
if (/<\/script/i.test(shim)) throw new Error('tools/sdk-cg.js: внутри есть </script>, встраивать нельзя');
try { new Function(shim); } catch (e) { throw new Error('tools/sdk-cg.js без комментариев не разбирается: ' + e.message); }

const name = f.basic ? 'cg-basic' : 'cg', zip = 'dist/uzorello-' + name + '.zip';
const src = read('index.html'), o = {build: buildId(), stamp: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), ads: f.basic ? false : undefined, sdk: [SDK_URL]};
const page = platformPage(src, SDK + '\n<script>' + shim + '</script>', o);

for (const p of ['dist/' + name, zip].concat(f.dev ? ['dist/cg-dev'] : [])) rmSync(outRoot() + p, {recursive: true, force: true});
const n = putDir('dist/' + name, page);
const list = zipDir('dist/' + name, zip);
if (f.dev) putDir('dist/cg-dev', platformPage(src, '<script src="mock-cg.js"></script>\n<script src="sdk-cg.js"></script>', {...o, dev: true, sdk: []}), {'mock-cg.js': 'tools/mock-cg.js', 'sdk-cg.js': 'tools/sdk-cg.js'});
console.log(`собрано: ${zip} (${list.length} файлов: index.html, icon-192.png, ws/ — ${n} иллюстраций), сборка ${o.build}` + (f.dev ? '; dist/cg-dev/ с макетом SDK' : ''));
