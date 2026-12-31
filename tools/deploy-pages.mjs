/* Выкладка пробной версии: npm run deploy → https://rock-n-rol-23.github.io/izraztsy/
   Берёт index.html и rate.js из последнего коммита (незакоммиченное на сайт не уходит), готовит страницу (tools/stamp.mjs) и отправляет её
   в публичный репозиторий Rock-n-rol-23/izraztsy. Туда попадают только страница, файл рейтинга rate.js (страница грузит его, только когда задан адрес рейтинга), картинки из tools/share, иллюстрации мастерской ws/*.webp, файл выключателей offers.json и короткий README:
   заметки, планы и макеты остаются здесь. Коммиты в публичном репозитории подписаны служебным адресом GitHub.
   --dry <папка> — только собрать файлы в папку, ничего не отправляя.
   --check — только проверить, что выкладываемые файлы совпадают с коммитом (иначе выкладка не идёт). */
import {execFileSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, copyFileSync, readdirSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {stampPage, stampRate} from './stamp.mjs';

const root = fileURLToPath(new URL('..', import.meta.url)), share = join(root, 'tools/share'), ws = join(root, 'ws');
const git = (args, cwd = root) => execFileSync('git', args, {cwd, encoding: 'utf8', maxBuffer: 1 << 26, env: {...process.env, TZ: 'UTC'}}).trim();
const REPO = 'https://github.com/Rock-n-rol-23/izraztsy.git', SITE = 'https://rock-n-rol-23.github.io/izraztsy/';
const WHO = ['-c', 'user.name=Rock-n-rol-23', '-c', 'user.email=67436723+Rock-n-rol-23@users.noreply.github.com'];
/* адрес и репозиторий остались от прежнего названия «Изразцы»: ссылку уже разослали игрокам */
const NAME = 'Узорелло — найди пару';
const TEXT = 'Спокойный пасьянс из расписных плиток. Пробная версия: откройте и играйте, устанавливать ничего не нужно.';

const sha = git(['rev-parse', '--short', 'HEAD']), stamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
/* Страница и выключатели берутся из коммита, картинки — с диска. Чтобы на сайт не ушло ничего незакоммиченного, выкладка при правках
   (и новых файлах) в выкладываемых путях не идёт вовсе; пробная сборка --dry об этом только предупреждает */
/* неизвестный ключ (опечатка в --dry или --check) не должен превращаться в настоящую выкладку */
const extra = process.argv.slice(2).filter((a, i, all) => a.startsWith('-') ? !['--dry', '--check'].includes(a) : all[i - 1] !== '--dry');
if (extra.length) { console.error('выкладка остановлена: непонятные параметры ' + extra.join(' ')); process.exit(2); }
const dirty = git(['status', '--porcelain', '--ignored', '--', 'index.html', 'rate.js', 'tools/share', 'ws', 'offers.json', 'tools/stamp.mjs', 'tools/deploy-pages.mjs']);
/* --check — только эта проверка: 0, если выкладывать можно, 1 — если в выкладываемых путях есть незакоммиченное */
if (process.argv.includes('--check')) { console.log(dirty ? 'есть незакоммиченное в выкладываемых файлах:\n' + dirty : 'выкладываемые файлы совпадают с коммитом ' + sha); process.exit(dirty ? 1 : 0); }
if (dirty && process.argv.indexOf('--dry') < 0) { console.error('выкладка остановлена: есть незакоммиченные правки в выкладываемых файлах\n' + dirty); process.exit(1); }
if (dirty) console.log('внимание: есть незакоммиченные правки, пробная сборка взяла страницу из коммита ' + sha + ', а картинки — с диска');
const page = stampPage(git(['show', 'HEAD:index.html']), {sha, stamp, url: SITE, title: NAME, text: TEXT}) + '\n';
const rate = stampRate(git(['show', 'HEAD:rate.js']), {sha});
/* Выключатели предложений (ТЗ 3.2, MON-09): файл offers.json из последнего коммита лежит рядом со страницей, игра читает его после загрузки.
   Чтобы включить или выключить предложение без обновления игры, достаточно поправить файл, закоммитить и выложить: страница при этом не меняется.
   Файла нет или он не читается — на сайт уходит «всё выключено» */
const OFF = '{"v":1,"offers":{"bonus":false,"video":false},"clear":""}';
const offersFile = raw => { try { const o = JSON.parse(raw); if (o && o.v === 1 && o.offers && typeof o.offers === 'object' && !Array.isArray(o.offers)) return JSON.stringify({v: 1, offers: {bonus: o.offers.bonus === true, video: o.offers.video === true}, clear: typeof o.clear === 'string' ? o.clear.slice(0, 40) : ''}); } catch (e) {} return OFF; };
let offers = OFF;
try { offers = offersFile(git(['show', 'HEAD:offers.json'])); } catch (e) {}
const put = dir => {
  writeFileSync(join(dir, 'index.html'), page);
  writeFileSync(join(dir, 'rate.js'), rate);
  writeFileSync(join(dir, 'offers.json'), offers + '\n');
  for (const f of readdirSync(share)) if (/\.(png|jpg)$/.test(f)) copyFileSync(join(share, f), join(dir, f));
  /* иллюстрации мастерской грузятся отдельно от страницы, по мере надобности */
  if (existsSync(ws)) { mkdirSync(join(dir, 'ws'), {recursive: true}); for (const f of readdirSync(ws)) if (/\.webp$/.test(f)) copyFileSync(join(ws, f), join(dir, 'ws', f)); }
  writeFileSync(join(dir, 'README.md'), `# ${NAME}\n\n${TEXT}\n\nИграть: ${SITE}\n`);
  writeFileSync(join(dir, '.nojekyll'), '');
};
const dry = process.argv.indexOf('--dry');
if (dry > 0) {
  const dir = process.argv[dry + 1];
  mkdirSync(dir, {recursive: true}); put(dir);
  console.log('собрано в ' + dir + ': ' + sha);
} else {
  const dir = mkdtempSync(join(tmpdir(), 'izraztsy-pages-'));
  try {
    git(['clone', '-q', REPO, dir]);
    const bare = h => h.replace(/<meta name="tiles-build"[^>]*>/, '').replace(/var cur='\w*'/, ''), bareR = j => j.replace(/const FOR = '\w*'/, ''), old = join(dir, 'index.html'), oldR = join(dir, 'rate.js');
    const read = f => existsSync(f) ? readFileSync(f, 'utf8') : '', before = read(old), beforeR = read(oldR);
    /* файл рейтинга несёт номер сборки страницы, поэтому они обновляются только вместе */
    const same = !!before && !!beforeR && bare(before) === bare(page) && bareR(beforeR) === bareR(rate);
    put(dir);
    if (same) { writeFileSync(old, before); writeFileSync(oldR, beforeR); }          /* игра та же: новый номер сборки сам по себе не повод обновлять страницу у игроков */
    git(['add', '-A'], dir);
    if (!git(['status', '--porcelain'], dir)) console.log('на сайте уже эта версия, выкладывать нечего');
    else {
      git([...WHO, 'commit', '-q', '-m', `Пробная версия ${sha}\n\nCo-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`], dir);
      git(['push', '-q', 'origin', 'HEAD:main'], dir);
      console.log(`выложено: ${sha} ${stamp}\n${SITE}`);
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
}
