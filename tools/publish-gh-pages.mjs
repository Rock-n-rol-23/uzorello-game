import {execFileSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, copyFileSync, readdirSync, existsSync, cpSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {stampPage, stampRate} from './stamp.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const share = join(root, 'tools/share'), ws = join(root, 'ws');
const git = (args, cwd = root) => execFileSync('git', args, {cwd, encoding: 'utf8', maxBuffer: 1 << 26}).trim();
const SITE = 'https://rock-n-rol-23.github.io/uzorello-game/';
const NAME = 'Узорелло — найди пару';
const TEXT = 'Спокойный пасьянс из расписных плиток. Пробная версия: откройте и играйте, устанавливать ничего не нужно.';

const sha = git(['rev-parse', '--short', 'HEAD']);
const stamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const page = stampPage(readFileSync(join(root, 'index.html'), 'utf8'), {sha, stamp, url: SITE, title: NAME, text: TEXT}) + '\n';
const rate = stampRate(readFileSync(join(root, 'rate.js'), 'utf8'), {sha});
const offers = readFileSync(join(root, 'offers.json'), 'utf8');

const put = dir => {
  writeFileSync(join(dir, 'index.html'), page);
  writeFileSync(join(dir, 'rate.js'), rate);
  writeFileSync(join(dir, 'offers.json'), offers.endsWith('\n') ? offers : offers + '\n');
  for (const f of readdirSync(share)) if (/\.(png|jpg)$/.test(f)) copyFileSync(join(share, f), join(dir, f));
  mkdirSync(join(dir, 'ws'), {recursive: true});
  for (const f of readdirSync(ws)) if (f.endsWith('.webp')) copyFileSync(join(ws, f), join(dir, 'ws', f));
  if (!existsSync(join(dir, '.nojekyll'))) writeFileSync(join(dir, '.nojekyll'), '');
};

git(['fetch', '-q', 'origin', 'gh-pages']);
const dir = mkdtempSync(join(tmpdir(), 'uzorello-gh-pages-'));
rmSync(dir, {recursive: true, force: true});
try {
  git(['worktree', 'add', '-q', '--detach', dir, 'origin/gh-pages']);
  const keepFiles = {}, keepDirs = {};
  for (const name of readdirSync(dir)) {
    if (name === '.git') continue;
    const from = join(dir, name);
    if (name === 'CNAME' || name === '.nojekyll') keepFiles[name] = readFileSync(from);
    else if (statSync(from).isDirectory() && name !== 'ws') keepDirs[name] = from;
  }
  const saved = {};
  for (const [name, from] of Object.entries(keepDirs)) {
    const dest = mkdtempSync(join(tmpdir(), 'uzorello-keep-'));
    cpSync(from, dest, {recursive: true});
    saved[name] = dest;
  }
  for (const name of readdirSync(dir)) if (name !== '.git') rmSync(join(dir, name), {recursive: true, force: true});
  put(dir);
  for (const [name, buf] of Object.entries(keepFiles)) writeFileSync(join(dir, name), buf);
  for (const [name, from] of Object.entries(saved)) cpSync(from, join(dir, name), {recursive: true});
  git(['add', '-A'], dir);
  if (!git(['status', '--porcelain'], dir)) {
    console.log('на gh-pages уже эта сборка ' + sha);
  } else {
    git(['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'commit', '-q', '-m', 'Страница игры: сборка ' + sha], dir);
    git(['push', '-q', 'origin', 'HEAD:gh-pages'], dir);
    console.log('выложено на gh-pages: ' + sha + ' ' + stamp);
  }
} finally {
  try { git(['worktree', 'remove', '--force', dir]); } catch (e) { rmSync(dir, {recursive: true, force: true}); }
}
