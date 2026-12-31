/* Сервер разработки: с флагом --lan его видит вся сеть Wi-Fi, поэтому кривой запрос не должен его ронять,
   а служебные папки (.git, .superpowers, .claude) наружу не отдаются. */
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = 20000 + (process.pid % 20000);
const at = p => `http://127.0.0.1:${port}${p}`;
let proc;

before(async () => {
  const env = {...process.env}; delete env.PORT;
  proc = spawn(process.execPath, ['tools/serve.mjs', '.', String(port)], {cwd: root, env, stdio: ['ignore', 'pipe', 'inherit']});
  await new Promise((ok, fail) => { proc.stdout.once('data', ok); proc.once('exit', () => fail(new Error('сервер не запустился'))); });
});
after(() => { proc.kill(); });

test('страница игры отдаётся', async () => {
  const r = await fetch(at('/'));
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/html/);
});

test('кривой адрес получает 400, сервер продолжает работать', async () => {
  for (const p of ['/%E0%A4%A', '/%', '/a%zz']) assert.equal((await fetch(at(p))).status, 400, p);
  assert.equal((await fetch(at('/index.html'))).status, 200);
});

test('служебные папки и файлы с точкой наружу не отдаются', async () => {
  for (const p of ['/.git/config', '/.git/HEAD', '/.gitignore', '/tools/../.git/config', '/%2egit/config', '/.claude/launch.json']) {
    assert.equal((await fetch(at(p))).status, 404, p);
  }
});

test('выйти за папку игры нельзя', async () => {
  for (const p of ['/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/etc/hosts', '/..%5c..%5cx']) {
    assert.notEqual((await fetch(at(p))).status, 200, p);
  }
});
