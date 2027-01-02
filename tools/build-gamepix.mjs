import {outRoot, flags, buildId, platformPage, putDir, zipDir, read} from './build-lib.mjs';
import {rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

export const SDK_URL = 'https://integration.gamepix.com/sdk/v3/gamepix.sdk.js';
const CONFIG = "<script>window.GamePixConfig = { lifecycle: 'manual' };</script>";
/* заголовок страницы на GamePix английский; остальные сборки берут его из index.html */
export const TITLE = 'Uzorello - Tile Pairs';
const titled = page => {
  const title = /<title>[^<]*<\/title>/;
  if (!title.test(page)) throw new Error('в index.html нет title');
  return page.replace(title, () => '<title>' + TITLE + '</title>');
};

function build() {
  const f = flags();
  if (f.ym) { console.error('сборка остановлена: счётчик (--ym) в сборке для GamePix не подключается'); process.exit(2); }
  if (f.iap) { console.error('сборка остановлена: покупки (--iap) в сборке для GamePix не подключаются'); process.exit(2); }
  if (f.basic) { console.error('сборка остановлена: ключ --basic только для CrazyGames'); process.exit(2); }
  const shim = read('tools/sdk-gamepix.js');
  if (/<\/script/i.test(shim)) throw new Error('tools/sdk-gamepix.js: внутри есть </script>, встраивать нельзя');

  const src = read('index.html'), o = {build: buildId(), stamp: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), sdk: [SDK_URL]};
  const page = titled(platformPage(src, CONFIG + '\n<script src="' + SDK_URL + '"></script>\n<script>' + shim + '</script>', o));

  for (const p of ['dist/gamepix', 'dist/uzorello-gamepix.zip'].concat(f.dev ? ['dist/gamepix-dev'] : [])) rmSync(outRoot() + p, {recursive: true, force: true});
  const n = putDir('dist/gamepix', page);
  const list = zipDir('dist/gamepix', 'dist/uzorello-gamepix.zip');
  if (f.dev) putDir('dist/gamepix-dev', titled(platformPage(src, CONFIG + '\n<script src="mock-gamepix.js"></script>\n<script src="sdk-gamepix.js"></script>', {...o, dev: true, sdk: []})), {'mock-gamepix.js': 'tools/mock-gamepix.js', 'sdk-gamepix.js': 'tools/sdk-gamepix.js'});
  console.log(`собрано: dist/uzorello-gamepix.zip (${list.length} файлов: index.html, icon-192.png, ws/ — ${n} иллюстраций), сборка ${o.build}` + (f.dev ? '; dist/gamepix-dev/ с макетом SDK' : ''));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) build();
