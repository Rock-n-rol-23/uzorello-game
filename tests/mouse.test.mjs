import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn, spawnSync, execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {tempBuildRoot} from './helpers.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const built = tempBuildRoot();
const py = spawnSync('python3', ['-c', 'from playwright.sync_api import sync_playwright'], {encoding: 'utf8'});
if (py.status !== 0) throw new Error('для проверки мыши нужен Python Playwright: python3 -m pip install playwright && python3 -m playwright install chromium\n' + (py.stderr || py.stdout));

const run = (...a) => execFileSync('node', a, {cwd: root, encoding: 'utf8'});
run('tools/build-yandex.mjs', '--dev');
run('tools/build-vk.mjs');
run('tools/build-cg.mjs');
run('tools/build-poki.mjs');
run('tools/build-gd.mjs');
run('tools/build-gamepix.mjs');

const mock = {
  ya: readFileSync(root + 'tools/mock-sdk.js', 'utf8'),
  cg: readFileSync(root + 'tools/mock-cg.js', 'utf8'),
  poki: readFileSync(root + 'tools/mock-poki.js', 'utf8'),
  gd: readFileSync(root + 'tools/mock-gd.js', 'utf8'),
  gamepix: readFileSync(root + 'tools/mock-gamepix.js', 'utf8'),
};

const sites = [
  {name: 'src', dir: '.', routes: []},
  {name: 'yandex', dir: built + 'dist/yandex', routes: [['**/sdk.js', mock.ya]]},
  {name: 'vk', dir: built + 'dist/vk', routes: []},
  {name: 'cg', dir: built + 'dist/cg', routes: [['https://sdk.crazygames.com/crazygames-sdk-v3.js', mock.cg]]},
  {name: 'poki', dir: built + 'dist/poki', routes: [['https://game-cdn.poki.com/scripts/v2/poki-sdk.js', mock.poki]]},
  {name: 'gd', dir: built + 'dist/gd', routes: [['https://html5.api.gamedistribution.com/main.min.js', mock.gd]]},
  {name: 'gamepix', dir: built + 'dist/gamepix', routes: [['https://integration.gamepix.com/sdk/v3/gamepix.sdk.js', mock.gamepix]]},
];

const sizes = [[1440, 900], [1280, 720]];
const env0 = {...process.env}; delete env0.PORT;

async function serve(dir, port) {
  const srv = spawn('node', ['tools/serve.mjs', dir, String(port)], {cwd: root, env: env0, stdio: 'ignore'});
  await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('сервер не поднялся: ' + dir)), 8000);
    const tick = () => fetch('http://127.0.0.1:' + port + '/').then(() => { clearTimeout(t); res(); }, () => { if (srv.exitCode != null) { clearTimeout(t); rej(new Error('сервер не поднялся: ' + dir)); } else setTimeout(tick, 80); });
    tick();
  });
  return srv;
}

const runner = `
import json, os, sys, importlib.util
from playwright.sync_api import sync_playwright
spec = importlib.util.spec_from_file_location('e2e_mouse', 'tools/e2e-mouse.py')
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
routes = json.loads(os.environ.get('TILES_ROUTE_BODIES', '[]'))
with sync_playwright() as p:
    browser = p.chromium.launch(args=['--no-sandbox', '--mute-audio'])
    orig = browser.new_context
    def new_context(*a, **k):
        ctx = orig(*a, **k)
        for url, body in routes:
            def handle(route, request=None, payload=body):
                route.fulfill(status=200, content_type='text/javascript; charset=utf-8', body=payload)
            ctx.route(url, handle)
        return ctx
    browser.new_context = new_context
    try:
        m.run_mouse(browser)
        m.run_touch(browser)
    finally:
        browser.close()
print('ok', os.environ['TILES_BASE'], os.environ['TILES_W']+'x'+os.environ['TILES_H'])
`;

test('мышь: клик с сдвигом, полка и касание на исходнике и сборках площадок', {timeout: 600000}, async () => {
  const servers = [];
  try {
    let port = 18700 + (process.pid % 500);
    for (const site of sites) {
      assert.ok(site.dir === '.' || existsSync(site.dir + '/index.html'), site.name);
      servers.push(await serve(site.dir, port));
      site.base = 'http://127.0.0.1:' + port + '/';
      port++;
    }
    for (const site of sites) {
      for (const [w, h] of sizes) {
        const r = spawnSync('python3', ['-c', runner], {
          cwd: root, encoding: 'utf8', timeout: 180000,
          env: {...env0, TILES_BASE: site.base, TILES_W: String(w), TILES_H: String(h), TILES_ROUTE_BODIES: JSON.stringify(site.routes)},
        });
        assert.equal(r.status, 0, site.name + ' ' + w + 'x' + h + '\n' + (r.stderr || r.stdout));
      }
    }
  } finally {
    for (const s of servers) try { s.kill(); } catch (e) {}
  }
});
