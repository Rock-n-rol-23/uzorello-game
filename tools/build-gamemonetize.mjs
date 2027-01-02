import {outRoot, flags, buildId, platformPage, forbid, putDir, zipDir, read} from './build-lib.mjs';
import {rmSync} from 'node:fs';

const raw = process.argv.slice(2);
const idArg = raw.find(a => a.startsWith('--game-id='));
const given = ((idArg ? idArg.slice('--game-id='.length) : process.env.GAMEMONETIZE_GAME_ID) || '').trim();
if (given && !/^[A-Za-z0-9_-]{1,64}$/.test(given)) { console.error('сборка остановлена: идентификатор игры GameMonetize — только латинские буквы, цифры, дефис и подчёркивание, до 64 знаков'); process.exit(2); }
const f = flags(raw.filter(a => !a.startsWith('--game-id=')));
if (f.ym) { console.error('сборка остановлена: счётчик (--ym) в сборке для GameMonetize не подключается'); process.exit(2); }
if (f.iap) { console.error('сборка остановлена: покупки (--iap) в сборке для GameMonetize не подключаются'); process.exit(2); }
if (f.basic) { console.error('сборка остановлена: ключ --basic только для CrazyGames'); process.exit(2); }
const SDK_URL = 'https://api.gamemonetize.com/sdk.js', TAG = 'gamemonetize-sdk', STUB = 'GAMEMONETIZE_GAME_ID_NOT_SET', TITLE = 'Uzorello';
const shim = read('tools/sdk-gamemonetize.js').replace(/[ \t]*\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n+/g, '\n').replace(/^\n+/, '');
if (/<\/script/i.test(shim)) throw new Error('tools/sdk-gamemonetize.js: внутри есть </script>, встраивать нельзя');
try { new Function(shim); } catch (e) { throw new Error('tools/sdk-gamemonetize.js без комментариев не разбирается: ' + e.message); }

const json = v => JSON.stringify(v).replace(/</g, '\\u003c');
const loader = url => '<script>(function(d,s,id){var js,fjs=d.getElementsByTagName(s)[0];if(d.getElementById(id))return;js=d.createElement(s);js.id=id;js.src=' + json(url)
  + ';fjs.parentNode.insertBefore(js,fjs);}(document,"script",' + json(TAG) + '));</script>';
const options = '<script>window.SDK_OPTIONS=' + json({gameId: given || STUB, autoAd: false}) + ';</script>';
const EDITS = [
  ['<html lang="ru"', '<html lang="en"'],
  [/<title>[^<]*<\/title>/, '<title>' + TITLE + '</title>'],
  ['const navLangs = () => (navigator.languages && navigator.languages.length ? navigator.languages : navigator.language);', "const navLangs = () => 'en';"],
  ['document.title = P.TXT[LANG].game;', "document.title = LANG === 'en' ? '" + TITLE + "' : P.TXT[LANG].game;"],
  ["window.addEventListener('uzorello:ads', e => { if (e.detail && e.detail.on === false) { PF.ads = false; adMarks(); if (card) drawCard(false); } });",
    "window.addEventListener('uzorello:ads', e => { const on = !(e.detail && e.detail.on === false); if ((PF.ads !== false) === on) return; PF.ads = on; adMarks(); if (card) drawCard(false); });"],
  ["go();\nif (outcome === 'error' && !card && !(tip && tip.text)) setTip({ k: 'ad', text: t('adFree') });",
    "if (outcome === 'error') { if (card) live.textContent = t('adFree'); else setTip({ k: 'ad', text: t('adFree') }); return; }\ngo();"],
  ["adFree: 'Видео сейчас недоступно. Помощь выдана бесплатно.'", "adFree: 'Видео сейчас недоступно. Попробуйте чуть позже.'"],
  ["adFree: 'No video is available right now. The help is free this time.'", "adFree: 'No video is available right now. Try again a little later.'"],
  ["adFree: 'Agora não há vídeo. Desta vez a ajuda é de graça.'", "adFree: 'Agora não há vídeo. Tente de novo daqui a pouco.'"]
];
const localized = page => EDITS.reduce((html, [from, to]) => {
  const parts = typeof from === 'string' ? html.split(from) : null;
  if (parts ? parts.length !== 2 : !from.test(html)) throw new Error('index.html изменился: не найдено ровно одно место «' + String(from).slice(0, 60) + '»');
  return parts ? parts.join(to) : html.replace(from, () => to);
}, page);

const src = read('index.html'), o = {build: buildId(), stamp: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), sdk: [SDK_URL]};
const page = localized(platformPage(src, options + '\n<script>' + shim + '</script>\n' + loader(SDK_URL), o));
forbid(page, o);
for (const bad of ['GD_OPTIONS', 'gdsdk', 'PokiSDK', 'GamePix', 'CrazyGames', 'vkBridge', 'src="/sdk.js"', 'UZORELLO_YM_ID=', 'UZORELLO_IAP=', 'mock-', '__mock']) {
  if (page.includes(bad)) throw new Error('в сборку для GameMonetize попало лишнее: ' + bad);
}
if (page.split(SDK_URL).length !== 2) throw new Error('адрес SDK должен встречаться в сборке один раз');
const zip = given ? 'dist/uzorello-gamemonetize.zip' : 'dist/uzorello-gamemonetize-NO-ID.zip';

for (const p of ['dist/gamemonetize', 'dist/uzorello-gamemonetize.zip', 'dist/uzorello-gamemonetize-NO-ID.zip'].concat(f.dev ? ['dist/gamemonetize-dev'] : [])) rmSync(outRoot() + p, {recursive: true, force: true});
const n = putDir('dist/gamemonetize', page);
const list = zipDir('dist/gamemonetize', zip);
if (f.dev) {
  const dev = localized(platformPage(src, options + '\n<script src="sdk-gamemonetize.js"></script>\n' + loader('mock-gamemonetize.js'), {...o, dev: true, sdk: []}));
  putDir('dist/gamemonetize-dev', dev, {'mock-gamemonetize.js': 'tools/mock-gamemonetize.js', 'sdk-gamemonetize.js': 'tools/sdk-gamemonetize.js'});
}
console.log(`собрано: ${zip} (${list.length} файлов: index.html, icon-192.png, ws/ — ${n} иллюстраций), сборка ${o.build}` + (f.dev ? '; dist/gamemonetize-dev/ с макетом SDK' : ''));
if (!given) console.warn('идентификатор игры не задан, в сборке заглушка. Этот архив на площадку загружать нельзя. Соберите снова: GAMEMONETIZE_GAME_ID=… npm run build:gamemonetize');
