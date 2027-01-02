/* Сборки для площадок: что попадает в архив и чего в нём быть не должно. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {platformPage, forbid} from '../tools/build-lib.mjs';
import {LEAK, ADS_OK} from '../tools/stamp.mjs';
import {tempBuildRoot} from './helpers.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const built = tempBuildRoot();
const read = f => readFileSync((f.startsWith('dist/') ? built : root) + f, 'utf8');
const run = (...a) => execFileSync('node', a, {cwd: root, encoding: 'utf8'});
const zipList = f => execFileSync('unzip', ['-Z1', built + f], {encoding: 'utf8'}).trim().split('\n').filter(x => !x.endsWith('/')).sort();
const ws = readdirSync(root + 'ws').filter(f => f.endsWith('.webp')).map(f => 'ws/' + f);
const scripts = page => [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const src = read('index.html');
const SDK = '<script src="/sdk.js"></script>';
/* чего в странице площадки быть не должно (требование модерации) */
const clean = (page, what) => {
  for (const [re, name] of [[/offers\.json/, 'offers.json'], [/rate\.js/, 'rate.js'], [/build-check/, 'самообновление'], [/\bfetch\s*\(/, 'fetch'], [/XMLHttpRequest|sendBeacon|WebSocket/, 'сетевой запрос'],
    [/__tiles/, 'служебные ручки'], [/\/\*|<!--/, 'комментарии'], [/<\/?(web|pf|ym|debug)>/, 'метки блоков'], [/metrika|UZORELLO_YM_ID\s*=(?!=)/, 'счётчик'], [/UZORELLO_IAP\s*=(?!=)/, 'включённые покупки']
  ]) assert.ok(!re.test(page), what + ': в сборке есть ' + name);
  const urls = (page.match(/https?:\/\/[^\s'"`)<]+/g) || []).filter(u => u !== 'http://www.w3.org/2000/svg');
  assert.deepEqual([...new Set(urls)], [], what + ': внешние адреса');
  for (const s of scripts(page)) new Function(s);
};

test('сборка для Яндекс Игр: SDK подключён один раз, раньше игры; исходник не тронут', () => {
  const out = run('tools/build-yandex.mjs', '--dev');
  assert.match(out, /собрано: dist\/uzorello-yandex\.zip/);
  const page = read('dist/yandex/index.html');
  assert.equal(page.split(SDK).length - 1, 1);
  assert.ok(page.indexOf(SDK) < page.indexOf('<script>\n') && page.indexOf(SDK) < page.indexOf('const PURE'), 'SDK стоит раньше кода игры');
  assert.ok(!src.includes('/sdk.js'), 'в исходной странице SDK не подключён');
  assert.ok(page.includes('<title>Узорелло — найди пару</title>'));
  assert.match(page, /<meta name="tiles-build" content="[0-9a-f]{7,}|<meta name="tiles-build" content="dev/);
  assert.match(page, /<link rel="icon" href="data:image\/svg\+xml,/, 'значок встроен: запроса за favicon.ico нет');
  clean(page.replace(SDK, ''), 'Яндекс');
  assert.equal(page.replace(ADS_OK, '').match(LEAK), null, 'служебных заметок и прежнего имени игры в тексте сборки нет');
  assert.ok(!/<script[^>]+src=/.test(page.replace(SDK, '')), 'других внешних скриптов нет');
});

test('сборка для Яндекс Игр: слой площадки на месте, сетевой код сайта вырезан', () => {
  run('tools/build-yandex.mjs', '--dev');
  const page = read('dist/yandex/index.html');
  for (const q of ['getPlayer({ scopes: false })', 'LoadingAPI', 'GameplayAPI', 'showFullscreenAdv', 'showRewardedVideo', 'game_api_pause', 'environment.i18n.lang', 'uzorello-funnel'])
    assert.ok(page.includes(q), 'в сборке нет ' + q);
  assert.ok(page.length < src.length * .9, 'комментарии и блоки сайта вырезаны');
});

test('архив для Яндекс Игр: index.html в корне, иллюстрации мастерской и значок, больше ничего', () => {
  run('tools/build-yandex.mjs', '--dev');
  assert.deepEqual(zipList('dist/uzorello-yandex.zip'), ['icon-192.png', 'index.html', ...ws].sort());
  assert.ok(ws.length >= 40, 'иллюстрации мастерской на месте');
  for (const f of zipList('dist/uzorello-yandex.zip')) assert.match(f, /^[a-zA-Z0-9._\/-]+$/, 'имя файла: ' + f);
  assert.ok(readFileSync(built + 'dist/uzorello-yandex.zip').length < 100 * 2 ** 20, 'архив меньше 100 МБ');
});

test('сборка с макетом: служебные ручки остаются, макет SDK лежит рядом; в архив они не попадают', () => {
  run('tools/build-yandex.mjs', '--dev');
  const dev = read('dist/yandex-dev/index.html');
  assert.ok(dev.includes('window.__tiles = ') && existsSync(built + 'dist/yandex-dev/sdk.js'));
  assert.ok(read('dist/yandex-dev/sdk.js').includes('window.YaGames = '));
  assert.ok(!/offers\.json|rate\.js|build-check|\bfetch\s*\(/.test(dev), 'сетевой код сайта вырезан и в сборке с макетом');
  assert.ok(!zipList('dist/uzorello-yandex.zip').includes('sdk.js'));
});

test('сборка для VK: библиотека и переходник встроены, внешних скриптов нет', () => {
  run('tools/build-vk.mjs', '--dev');
  const page = read('dist/vk/index.html');
  const lib = page.indexOf('window.vkBridge=window.vkConnect='), shim = page.indexOf("send('VKWebAppInit'"), game = page.indexOf('const PURE');
  assert.ok(lib > 0 && shim > lib && game > shim, 'порядок: библиотека VK Bridge, переходник, игра');
  assert.ok(!/<script[^>]+src=/.test(page), 'внешних скриптов нет');
  assert.ok(!page.includes('/sdk.js') && !page.includes('mock-vk'));
  for (const q of ['VKWebAppCheckNativeAds', 'VKWebAppShowNativeAds', 'VKWebAppStorageGet', 'VKWebAppStorageSet', 'VKWebAppViewHide', 'VKWebAppViewRestore', 'vk_language'])
    assert.ok(page.includes(q), 'в сборке нет ' + q);
  /* библиотека VK — чужой код со своими служебными строками; проверяется всё, кроме неё */
  const bridge = read('tools/vendor/vk-bridge-3.1.0.min.js');
  assert.ok(page.includes(bridge), 'библиотека встроена без изменений');
  clean(page.replace(bridge, ''), 'VK');
  assert.deepEqual(zipList('dist/uzorello-vk.zip'), ['icon-192.png', 'index.html', ...ws].sort());
  const dev = read('dist/vk-dev/index.html');
  assert.ok(dev.includes('<script src="mock-vk.js"></script>\n<script src="sdk-vk.js"></script>') && dev.includes('window.__tiles = '));
  assert.ok(existsSync(built + 'dist/vk-dev/mock-vk.js') && existsSync(built + 'dist/vk-dev/sdk-vk.js'));
});

test('библиотека VK Bridge лежит в репозитории без изменений: сумма файла сходится, лицензия рядом', () => {
  assert.equal(createHash('sha256').update(readFileSync(root + 'tools/vendor/vk-bridge-3.1.0.min.js')).digest('hex'), '715c31f8794386a5701786e67a3d9d244890ac43e34e7a16a871b0eaf3d01f97');
  assert.match(read('tools/vendor/vk-bridge-LICENSE'), /MIT/);
  assert.match(read('tools/build-vk.mjs'), /715c31f8794386a5701786e67a3d9d244890ac43e34e7a16a871b0eaf3d01f97/, 'сборка сверяет ту же сумму');
});

test('ключи сборки: покупка, счётчик и Basic включаются только явно', () => {
  const plain = platformPage(src, SDK, {build: 't'});
  assert.ok(!plain.includes('UZORELLO_IAP=') && !plain.includes('metrika') && !plain.includes('UZORELLO_VK_ITEMS='));
  const iap = platformPage(src, SDK, {build: 't', iap: true});
  assert.ok(iap.includes('<script>window.UZORELLO_IAP=true;</script>\n' + SDK), 'ключ покупки стоит раньше SDK и игры');
  const ym = platformPage(src, SDK, {build: 't', ym: '12345'});
  assert.ok(ym.includes('window.UZORELLO_YM_ID=12345;') && ym.includes('https://mc.yandex.ru/metrika/tag.js'), 'счётчик включён номером');
  const vk = platformPage(src, SDK, {build: 't', iap: true, vkItems: [{id: 'noAds', price: ''}]});
  assert.ok(vk.includes('window.UZORELLO_VK_ITEMS=[{"id":"noAds","price":""}];'));
  const basic = platformPage(src, SDK, {build: 't', ads: false});
  assert.ok(basic.includes('<script>window.UZORELLO_ADS=false;</script>\n' + SDK));
  for (const bad of [['tools/build-yandex.mjs', '--prod'], ['tools/build-yandex.mjs', '--ym=abc'], ['tools/build-vk.mjs', '--ym=1'], ['tools/build-poki.mjs', '--basic'], ['tools/build-cg.mjs', '--iap']]) {
    const r = spawnSync('node', bad, {cwd: root, encoding: 'utf8'});
    assert.equal(r.status, 2, bad.join(' ')); assert.match(r.stderr, /сборка остановлена/);
  }
});

test('сборка останавливается, если в страницу попал сетевой код вне блока web', () => {
  const inject = code => src.replace('/*</pure>*/', () => '/*</pure>*/\n' + code);
  for (const code of ["fetch('offers.json');", "const u = 'https://example.org/x';", "navigator.sendBeacon('/c');", "import('./rate.js');"])
    assert.throws(() => platformPage(inject(code), SDK, {}), /в сборку площадки попало лишнее/, code);
  assert.throws(() => forbid('<p>x</p><!-- заметка -->'), /комментарии/);
  assert.throws(() => forbid('<p>план 3: показать рекламу</p>'), /служебный текст/);
  assert.throws(() => platformPage(src.replace(/<meta name="viewport"[^>]*>/, ''), SDK, {}), /meta viewport/);
});

test('сборки для разных площадок не стирают друг друга; страница для сети по-прежнему без слоя площадки', async () => {
  run('tools/build-vk.mjs'); run('tools/build-yandex.mjs');
  assert.ok(existsSync(built + 'dist/vk/index.html') && existsSync(built + 'dist/uzorello-vk.zip') && existsSync(built + 'dist/yandex/index.html') && existsSync(built + 'dist/uzorello-yandex.zip'));
  assert.ok(!existsSync(built + 'dist/yandex-dev') && !existsSync(built + 'dist/vk-dev'), 'без --dev папки с макетом не остаётся');
  const {stampPage} = await import('../tools/stamp.mjs');
  const web = stampPage(src, {sha: 'abc1234', stamp: '2027-01-01T00:00:00Z', url: 'https://example.org/', title: 'Узорелло — найди пару', text: 'Проверка'});
  assert.ok(!/getPlayer|showRewardedVideo|game_api_pause|<\/?pf>/.test(web), 'в странице для сети слоя площадки нет');
  assert.ok(web.includes('build-check'), 'самообновление страницы для сети на месте');
  for (const s of scripts(web)) new Function(s);
});
