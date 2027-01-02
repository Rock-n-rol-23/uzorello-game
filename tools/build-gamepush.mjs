import {root, flags, buildId, platformPage, putDir, zipDir, read} from './build-lib.mjs';
import {rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

export const MIRRORS = ['https://gs.eponesh.com/sdk/game-score.js', 'https://s3.gamepush.com/files/gs/sdk/game-score.js',
  'https://s3-eu.gamepush.com/sdk/game-score.js', 'https://gamepush.com/sdk/game-score.js'];
export const STUB = {projectId: 'GAMEPUSH_PROJECT_ID_NOT_SET', publicToken: 'GAMEPUSH_PUBLIC_TOKEN_NOT_SET'};
const ENCODED = 'aHR0cHM6Ly9ncy5lcG9uZXNoLmNvbS9zZGsvZ2FtZS1zY29yZS5qcyxodHRwczovL3MzLmdhbWVwdXNoLmNvbS9maWxlcy9ncy9zZGsvZ2FtZS1zY29yZS5qcyxodHRwczovL3MzLWV1LmdhbWVwdXNoLmNvbS9zZGsvZ2FtZS1zY29yZS5qcyxodHRwczovL2dhbWVwdXNoLmNvbS9zZGsvZ2FtZS1zY29yZS5qcw==';
const SAMPLES = ['2782', 'xT3RpsJMXpKWHPrTWkv3VBeHJKvCBccT'];
const KEYS = /^--(project-id|public-token)=/;

export const loader = ({projectId, publicToken}) => '<script>((s,c,o,r,e)=>{var f=0,t={},p=0,m=r.length,w=[],j=u=>{if(f||t[u])return;f=1;t[u]=1;var d=c.createElement(o);d.async=1;d.src=u+e;d.onerror=()=>{f=0;n()};var a=c.getElementsByTagName(o)[0];a.parentNode.insertBefore(d,a)},n=()=>{for(var k=0;k<w.length;k++)if(!t[w[k]])return j(w[k])},q=()=>{++p>=m&&!f&&n()};r.forEach(u=>s.fetch(u,{method:"HEAD"}).then(x=>{x&&x.ok?(w.push(u),j(u)):q()}).catch(q));s.setTimeout(()=>{f||n()},5000)})(window,document,"script",atob("' + ENCODED + '").split(","),"?projectId=' + projectId + '&publicToken=' + publicToken + '&callback=onGPInit");</script>';

export function ids(argv = process.argv, env = process.env) {
  const pick = (key, name) => { const a = argv.find(v => v.startsWith('--' + key + '=')); return (a ? a.slice(key.length + 3) : env[name] || '').trim(); };
  const projectId = pick('project-id', 'GAMEPUSH_PROJECT_ID'), publicToken = pick('public-token', 'GAMEPUSH_PUBLIC_TOKEN');
  if (!projectId && !publicToken) return {...STUB, real: false};
  if (!projectId || !publicToken) throw new Error('нужны оба значения: GAMEPUSH_PROJECT_ID и GAMEPUSH_PUBLIC_TOKEN');
  if (!/^\d{1,12}$/.test(projectId)) throw new Error('GAMEPUSH_PROJECT_ID не похож на настоящий: нужны только цифры');
  if (!/^[A-Za-z0-9]{16,64}$/.test(publicToken)) throw new Error('GAMEPUSH_PUBLIC_TOKEN не похож на настоящий: нужны 16–64 латинские буквы и цифры');
  if (SAMPLES.includes(projectId) || SAMPLES.includes(publicToken)) throw new Error('это значения из примера в документации GamePush, а не ваши');
  return {projectId, publicToken, real: true};
}

function build() {
  if (Buffer.from(ENCODED, 'base64').toString() !== MIRRORS.join(',')) throw new Error('список зеркал SDK не совпадает с загрузчиком');
  const raw = process.argv.slice(2), f = flags(raw.filter(a => !KEYS.test(a)));
  if (f.ym) { console.error('сборка остановлена: счётчик (--ym) в сборке для GamePush не подключается'); process.exit(2); }
  if (f.iap) { console.error('сборка остановлена: покупки (--iap) в сборке для GamePush не подключаются'); process.exit(2); }
  if (f.basic) { console.error('сборка остановлена: ключ --basic только для CrazyGames'); process.exit(2); }
  let found;
  try { found = ids(raw); } catch (e) { console.error('сборка остановлена: ' + e.message); process.exit(2); }
  const shim = read('tools/sdk-gamepush.js').replace(/[ \t]*\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n+/g, '\n').replace(/^\n+/, '');
  if (/<\/script/i.test(shim)) throw new Error('tools/sdk-gamepush.js: внутри есть </script>, встраивать нельзя');
  try { new Function(shim); } catch (e) { throw new Error('tools/sdk-gamepush.js без комментариев не разбирается: ' + e.message); }

  const src = read('index.html'), o = {build: buildId(), stamp: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), sdk: []};
  if (src.split('</body>').length !== 2) throw new Error('в index.html должен быть один </body>: перед ним встаёт загрузчик SDK');
  const tail = (page, code) => page.replace('</body>', () => code + '\n</body>');
  const page = tail(platformPage(src, '<script>' + shim + '</script>', o), loader(found));
  for (const bad of ['mock-gamepush', '__tiles', '/*', '<!--']) if (page.includes(bad)) throw new Error('в сборку для GamePush попало лишнее: ' + bad);
  const zip = found.real ? 'dist/uzorello-gamepush.zip' : 'dist/uzorello-gamepush-NO-ID.zip';

  for (const p of ['dist/gamepush', 'dist/uzorello-gamepush.zip', 'dist/uzorello-gamepush-NO-ID.zip'].concat(f.dev ? ['dist/gamepush-dev'] : [])) rmSync(root + p, {recursive: true, force: true});
  const n = putDir('dist/gamepush', page);
  const list = zipDir('dist/gamepush', zip);
  if (f.dev) putDir('dist/gamepush-dev', tail(platformPage(src, '<script src="sdk-gamepush.js"></script>', {...o, dev: true}), '<script src="mock-gamepush.js"></script>'), {'mock-gamepush.js': 'tools/mock-gamepush.js', 'sdk-gamepush.js': 'tools/sdk-gamepush.js'});
  console.log(`собрано: ${zip} (${list.length} файлов: index.html, icon-192.png, ws/ — ${n} иллюстраций), сборка ${o.build}` + (f.dev ? '; dist/gamepush-dev/ с макетом SDK' : ''));
  if (!found.real) console.warn('ВНИМАНИЕ: идентификаторы GamePush не заданы, в сборке заглушки. Этот архив на площадку загружать НЕЛЬЗЯ.\n'
    + 'Возьмите ID проекта и публичный токен в панели GamePush и соберите заново: GAMEPUSH_PROJECT_ID=… GAMEPUSH_PUBLIC_TOKEN=… npm run build:gamepush');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) build();
