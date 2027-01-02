import {outRoot, flags, buildId, platformPage, putDir, zipDir, read} from './build-lib.mjs';
import {rmSync} from 'node:fs';

const raw = process.argv.slice(2);
const idArg = raw.find(a => a.startsWith('--game-id='));
const given = ((idArg ? idArg.slice('--game-id='.length) : process.env.GD_GAME_ID) || '').trim();
if (given && !/^[a-z0-9-]{16,64}$/i.test(given)) { console.error('сборка остановлена: идентификатор игры не похож на настоящий'); process.exit(2); }
const f = flags(raw.filter(a => !a.startsWith('--game-id=')));
if (f.ym) { console.error('сборка остановлена: счётчик (--ym) в сборке для GameDistribution не подключается'); process.exit(2); }
if (f.iap) { console.error('сборка остановлена: покупки (--iap) в сборке для GameDistribution не подключаются'); process.exit(2); }
if (f.basic) { console.error('сборка остановлена: ключ --basic только для CrazyGames'); process.exit(2); }
const SDK_URL = 'https://html5.api.gamedistribution.com/main.min.js', TAG = 'gamedistribution-jssdk', STUB = 'GD_GAME_ID_NOT_SET';
const id = given || STUB;
const shim = read('tools/sdk-gd.js').replace(/[ \t]*\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n+/g, '\n').replace(/^\n+/, '');
if (/<\/script/i.test(shim)) throw new Error('tools/sdk-gd.js: внутри есть </script>, встраивать нельзя');
try { new Function(shim); } catch (e) { throw new Error('tools/sdk-gd.js без комментариев не разбирается: ' + e.message); }

const src = read('index.html'), o = {build: buildId(), stamp: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), sdk: [SDK_URL, 'https://html5.api.gamedistribution.com/']};
const options = '<script>window.GD_OPTIONS=' + JSON.stringify({gameId: id, advertisementSettings: {autoplay: false}}) + ';</script>';
const head = options + '\n<script>' + shim + '</script>\n<script async id="' + TAG + '" src="' + SDK_URL + '"></script>';
const page = platformPage(src, head, o);
const zip = given ? 'dist/uzorello-gd.zip' : 'dist/uzorello-gd-NO-ID.zip';

for (const p of ['dist/gd', 'dist/uzorello-gd.zip', 'dist/uzorello-gd-NO-ID.zip'].concat(f.dev ? ['dist/gd-dev'] : [])) rmSync(outRoot() + p, {recursive: true, force: true});
const n = putDir('dist/gd', page);
const list = zipDir('dist/gd', zip);
if (f.dev) putDir('dist/gd-dev', platformPage(src, options + '\n<script src="sdk-gd.js"></script>\n<script src="mock-gd.js"></script>', {...o, dev: true, sdk: []}), {'mock-gd.js': 'tools/mock-gd.js', 'sdk-gd.js': 'tools/sdk-gd.js'});
console.log(`собрано: ${zip} (${list.length} файлов: index.html, icon-192.png, ws/ — ${n} иллюстраций), сборка ${o.build}` + (f.dev ? '; dist/gd-dev/ с макетом SDK' : ''));
if (!given) console.warn('идентификатор игры не задан, в сборке заглушка. Этот архив на площадку загружать нельзя. Соберите снова: GD_GAME_ID=… npm run build:gd');
