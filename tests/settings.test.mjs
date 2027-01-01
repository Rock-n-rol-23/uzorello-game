import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdirSync, writeFileSync, rmSync, cpSync, mkdtempSync} from 'node:fs';
import {spawn, spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {stampPage} from '../tools/stamp.mjs';
import {PURE} from './pure.mjs';

const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const o = {sha: 'abc1234', stamp: '2027-01-01T12:00:00Z', url: 'https://example.test/x/', title: 'Узорелло — найди пару', text: 'Текст'};
const root = new URL('..', import.meta.url).pathname;

test('выкладка: setBuy и cloudOn остаются в словарях страницы для сети', () => {
  const page = stampPage(src, o);
  const pure = new Function(page.match(/const PURE = [\s\S]*?\n\}\)\(\);(?=\nlet PF = \{)/)[0] + '; return PURE;')();
  for (const l of ['ru', 'en', 'pt']) {
    assert.equal(typeof pure.TXT[l].setBuy, 'string', l + '.setBuy');
    assert.equal(typeof pure.TXT[l].cloudOn, 'string', l + '.cloudOn');
    assert.ok(pure.TXT[l].setBuy.length > 2 && pure.TXT[l].cloudOn.length > 8, l);
  }
  assert.equal(PURE.TXT.ru.setBuy, 'Покупки');
  assert.match(src, /sect\(t\('setBuy'\), buy1\)/);
  assert.match(src, /PF\.on \? t\('cloudOn'\) : t\('trial'\)/);
});

test('выкладка: «Настройки» открываются на странице для сети', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'uzorello-pages-'));
  const pageHtml = stampPage(src, o);
  writeFileSync(dir + '/index.html', pageHtml);
  cpSync(new URL('../ws', import.meta.url), dir + '/ws', {recursive: true});
  const port = 20000 + (process.pid % 20000);
  const env = {...process.env}; delete env.PORT;
  const srv = spawn('node', ['tools/serve.mjs', dir, String(port)], {cwd: root, env, stdio: 'ignore'});
  const stop = () => { try { srv.kill(); } catch (e) {} };
  try {
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('сервер не поднялся')), 8000);
      const tick = () => fetch('http://127.0.0.1:' + port + '/').then(() => { clearTimeout(t); res(); }, () => { if (srv.exitCode != null) { clearTimeout(t); rej(new Error('сервер не поднялся')); } else setTimeout(tick, 80); });
      tick();
    });
    const html = await (await fetch('http://127.0.0.1:' + port + '/')).text();
    assert.match(html, /<meta name="tiles-build" content="abc1234 /);
    assert.match(html, /setBuy/);
    assert.match(html, /cloudOn/);
    const py = `
from playwright.sync_api import sync_playwright
errs = []
with sync_playwright() as p:
    b = p.chromium.launch(args=['--no-sandbox'])
    page = b.new_page(viewport={'width': 390, 'height': 844})
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto('http://127.0.0.1:${port}/', wait_until='domcontentloaded')
    page.wait_for_timeout(900)
    if page.locator('button[data-scr="settings"]').count() == 0:
        home = page.locator('[data-act="home"]').first
        home.click(force=True)
        page.wait_for_timeout(500)
    page.locator('button[data-scr="settings"]').first.click(timeout=8000)
    page.wait_for_timeout(400)
    body = page.inner_text('body')
    if not any(s in body for s in ('Настройки', 'Settings', 'Configurações')):
        raise SystemExit('settings screen missing: ' + body[:400] + '\\n' + '\\n'.join(errs))
    if any('replace' in e for e in errs):
        raise SystemExit('\\n'.join(errs))
    b.close()
if errs:
    raise SystemExit('\\n'.join(errs))
`;
    const r = spawnSync('python3', ['-c', py], {encoding: 'utf8'});
    if (r.status !== 0 && /No module named ['"]playwright['"]/.test(r.stderr + r.stdout)) {
      assert.match(pageHtml, /setBuy/);
      assert.match(pageHtml, /cloudOn/);
      return;
    }
    assert.equal(r.status, 0, r.stderr || r.stdout);
  } finally { stop(); rmSync(dir, {recursive: true, force: true}); }
});
