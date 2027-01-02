/* S10a: две мелочи приёмки сборки 2b8fa6f и награда «Идеальный расклад». Поведение в браузере проверяют сценарии scrback, perfect* и обход окон;
   здесь — правила и то, что в коде игры остались сами правки. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PURE as P} from './pure.mjs';

const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), sweep = readFileSync(new URL('../tools/frame-sweep.js', import.meta.url), 'utf8');

test('возврат на прежний экран не скрывает экран: завеса не запускается заново', () => {
  const f = src.match(/function closeScreen\(stay\) \{[\s\S]*?\n\}/)[0];
  assert.ok(f.indexOf('if (prev) return openScreen(prev') < f.indexOf('$scr.hidden = true'), 'экран скрывается до возврата на прежний');
  assert.equal(f.split('$scr.hidden = true').length, 2);
});
test('карточка победы: строка под заголовком уходит ниже значка «Домой», если дотягивается до него; обход карточек это проверяет', () => {
  assert.match(src, /blocks\[0\]\.w > cw - 2 \* \(34 \+ 22 \+ 6\) \? Math\.max\(0, 62 - \(over \? 46 : L\.top\) - head - \(head \? L\.gap : 0\)\)/);
  assert.match(sweep, /v3\.winLong = sub\(subs\[0\]\); v3\.winLong1 = sub\(/);
});

/* ---------- «Идеальный расклад» ---------- */
import {execFileSync} from 'node:child_process';
const D = '2026-12-25', js = o => JSON.parse(JSON.stringify(o));
const win = (n, o = {}) => ({mode: 'main', n, p: 300 + n, stars: 3, rv: 4, r: 0, s: 0, f: 0, h: 0, c: 0, sec: 60, norm: 120, pairs: 18, most: 2, date: D, panno: 0, ...o});

test('условие: обычная победа с №3 без полки, подсказок, перемешивания, отмен и третьего места; чего не хватило — одна причина', () => {
  assert.equal(P.perfect(win(3)), true); assert.equal(P.perfectMiss(win(3)), '');
  for (const [o, why] of [[{s: 1}, 'полка'], [{h: 1}, 'подсказка'], [{f: 1}, 'перемешивание'], [{r: 1}, 'отмена'], [{r: null}, 'возвраты неизвестны'], [{c: 1}, 'третье место'], [{easy: 1}, 'лёгкая попытка'], [{n: 1}, '№1'], [{n: 2}, '№2'], [{mode: 'day', n: 0}, 'заказ дня'], [{pairs: 0}, 'пустая партия']]) assert.equal(P.perfect(win(3, o)), false, why);
  assert.equal(P.perfect(win(7, {mode: 'again'})), true, 'повтор номера считается');
  assert.equal(P.perfectMiss(win(3, {s: 2})), 'shelf'); assert.equal(P.perfectMiss(win(3, {c: 1})), 'slot'); assert.equal(P.perfectMiss(win(3, {s: 2, c: 1})), 'shelf', 'одна ближайшая причина');
  /* победа не на три звезды цели об идеальном раскладе не получает: ей нужна звезда */
  for (const o of [{h: 1, s: 1}, {f: 1, s: 1}, {r: 2, s: 1}, {easy: 1, s: 1}, {n: 2, s: 1}, {mode: 'day', s: 1}]) assert.equal(P.perfectMiss(win(3, o)), '', JSON.stringify(o));
});

test('отметка на номере: ставится идеальной победой, только появляется, прежним рекордам задним числом не ставится', () => {
  let r = P.recordWin(P.newProgress(), win(3));
  assert.equal(r.pf, true); assert.equal(r.pfm, ''); assert.equal(r.pr.best[3].pf, 1); assert.ok(r.marks.includes('ideal') && !r.marks.includes('ideal10'));
  /* слабый повтор отметку не снимает и цели об идеальном не даёт */
  r = P.recordWin(r.pr, win(3, {s: 3, p: 100})); assert.equal(r.pf, false); assert.equal(r.pfm, ''); assert.equal(r.pr.best[3].pf, 1); assert.ok(!r.marks.includes('ideal'), 'знак выдаётся один раз');
  /* три звезды с полкой: отметки нет, цель названа; №1 и №2, лёгкая попытка и заказ дня не считаются */
  const a = P.recordWin(P.newProgress(), win(4, {s: 1})); assert.equal(a.pr.best[4].s, 3); assert.equal('pf' in a.pr.best[4], false); assert.equal(a.pfm, 'shelf'); assert.ok(!a.marks.includes('ideal'));
  const slot = P.recordWin(P.newProgress(), win(4, {c: 1})); assert.equal(slot.pfm, 'slot'); assert.equal('pf' in slot.pr.best[4], false);
  for (const n of [1, 2]) { const q = P.recordWin(P.newProgress(), win(n)); assert.equal('pf' in q.pr.best[n], false); assert.ok(!q.pf && !q.pfm && !q.marks.includes('ideal'), '№' + n); }
  const easy = P.recordWin(P.newProgress(), win(5, {easy: 1, stars: 1})); assert.equal('pf' in easy.pr.best[5], false); assert.ok(!easy.pf);
  const day = P.recordWin(P.newProgress(), win(0, {mode: 'day', deal: D})); assert.deepEqual(day.pr.best, {}); assert.ok(!day.pf && !day.pfm && !day.marks.includes('ideal'));
  /* рекорд прежней сборки: три звезды без отметки остаются без неё, пока не будет новой идеальной победы */
  const old = P.readProgress({v: 3, hard: {}, best: {3: {p: 346, s: 3, t: 50, d: '2026-12-20', h: 1, v: 4, nr: 1, a: 1}}, marks: {three: '2026-12-20'}});
  assert.equal('pf' in old.best[3], false); assert.equal(P.perfectN(old), 0);
  assert.equal(P.recordWin(old, win(3, {s: 1})).pr.best[3].pf, undefined); assert.equal(P.recordWin(old, win(3)).pr.best[3].pf, 1);
});

test('достижения: «Идеальный расклад» за первую идеальную победу, «Десять идеальных» за десять номеров; каждое один раз', () => {
  let pr = P.newProgress(); const got = [];
  for (let n = 3; n <= 13; n++) { const r = P.recordWin(pr, win(n)); pr = r.pr; got.push(r.marks.filter(k => k.startsWith('ideal')).join()); }
  assert.deepEqual(got, ['ideal', '', '', '', '', '', '', '', '', 'ideal10', '']); assert.equal(P.perfectN(pr), 11);
  /* десять побед на одном номере — это один номер */
  let one = P.newProgress(); for (let i = 0; i < 12; i++) one = P.recordWin(one, win(3, {mode: i ? 'again' : 'main'})).pr;
  assert.equal(P.perfectN(one), 1); assert.equal(one.marks.ideal10, undefined);
  assert.ok(P.MARKS.includes('ideal') && P.MARKS.includes('ideal10')); assert.equal(P.MARKS.length, 14);
});

test('идеальный расклад не меняет счёт, звёзды, звание, печати и рекорд', () => {
  const strip = pr => js({...pr, best: Object.fromEntries(Object.entries(pr.best).map(([n, {pf, ...r}]) => [n, r])), marks: Object.fromEntries(Object.entries(pr.marks).filter(([k]) => !k.startsWith('ideal'))), fresh: 0});
  const a = P.recordWin(P.newProgress(), win(9)), b = P.recordWin(P.newProgress(), win(9, {c: 1}));
  assert.deepEqual(strip(a.pr), strip(b.pr)); assert.equal(P.points(a.pr), P.points(b.pr)); assert.deepEqual([a.up, a.quick, a.star, a.rank], [b.up, b.quick, b.star, b.rank]);
  const q = {n: 9, pairs: 18, ser: 3, h: 0, s: 0, f: 0, r: 0, ms: 60000, cls: 0};
  assert.equal(P.score(q).stars, 3); assert.equal('pf' in P.score(q), false);
  assert.equal(P.pvKey(), 'r' + P.RULES_V + 'g' + P.GEN + 'm' + P.MAP_V + 'o' + P.ORD_V + 'a' + P.ART_V); assert.equal(P.pvKey(), 'r4g1m3o1a5', 'ключ версий: правила прежние, рисунки версии 5 (золотой ключ, плитки под замком и морозные)');
});

test('сохранение, перенос и слияние: отметка читается только как 1, переживает экспорт и импорт, при слиянии не теряется', () => {
  const pr = P.recordWin(P.recordWin(P.newProgress(), win(3)).pr, win(4, {s: 1})).pr;
  assert.deepEqual(js(P.readProgress(js(pr))).best, js(pr.best));
  for (const bad of [true, 2, '1', 0, null]) assert.equal('pf' in P.readProgress({...js(pr), best: {3: {...pr.best[3], pf: bad}}}).best[3], false, String(bad));
  const str = P.exportPack({pr, main: null, panno: P.newPanno(), set: {}}, D), back = P.exportRead(str);
  assert.equal(back.ok, true); assert.equal(back.data.pr.best[3].pf, 1); assert.equal('pf' in back.data.pr.best[4], false);
  const plain = P.readProgress({v: 3, hard: {}, best: {3: {p: 900, s: 3, t: 20, d: D, h: 1}, 4: {p: 10, s: 1, t: 90, d: D, h: 0}}});
  for (const m of [P.mergeProgress(pr, plain), P.mergeProgress(plain, pr)]) { assert.equal(m.best[3].pf, 1); assert.equal(m.best[3].p, 900); assert.equal('pf' in m.best[4], false); }
  assert.equal('pf' in P.mergeProgress(plain, plain).best[3], false);
});

test('старая вкладка: сборка 2b8fa6f читает новое сохранение, отбрасывает отметку и новые знаки, прогресс цел', () => {
  let page; try { page = execFileSync('git', ['show', '2b8fa6f:index.html'], {encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore']}); } catch (e) { return; }   /* копия без истории: проверить нечем */
  const Old = new Function(page.match(/\/\*<pure>\*\/([\s\S]*?)\/\*<\/pure>\*\//)[1] + ';return PURE;')();
  let pr = P.newProgress(); for (let n = 1; n <= 6; n++) pr = P.recordWin(pr, win(n)).pr;
  const seen = Old.readProgress(js(pr));
  assert.ok(seen, 'прежняя сборка не прочитала сохранение'); assert.equal(Object.keys(seen.best).length, 6); assert.equal(seen.next, 7); assert.equal(Old.points(seen), P.points(pr));
  assert.equal('pf' in seen.best[3], false); assert.equal(seen.marks.ideal, undefined); assert.equal(seen.marks.three, D);
  for (const n of [3, 4, 5, 6]) assert.deepEqual(js(seen.best[n]), js((({pf, ...r}) => r)(pr.best[n])));
  /* и обратно: то, что записала старая вкладка, новая сборка читает; отметок там уже нет — они вернутся новой идеальной победой */
  const again = P.readProgress(js(seen)); assert.equal(P.perfectN(again), 0); assert.equal(P.recordWin(again, win(3, {mode: 'again'})).pr.best[3].pf, 1);
});

test('тексты: знаки, строка победы, цель и правило — на обоих языках, без запрещённого слова', () => {
  for (const l of ['ru', 'en']) {
    const all = [P.say(l, 'mark', {k: 'ideal'}), P.say(l, 'markHow', {k: 'ideal'}), P.say(l, 'mark', {k: 'ideal10'}), P.say(l, 'markHow', {k: 'ideal10'}), P.say(l, 'newMark', {k: 'ideal'}), P.TXT[l].perfect, P.TXT[l].how4v, P.say(l, 'goal', {goal: 'perfect', miss: 'shelf'}), P.say(l, 'goal', {goal: 'perfect', miss: 'slot'})];
    for (const s of all) assert.ok(s && typeof s === 'string' && !/израз|undefined/i.test(s), l + ': ' + s);
  }
  assert.equal(P.say('ru', 'mark', {k: 'ideal'}), 'Идеальный расклад'); assert.equal(P.say('ru', 'mark', {k: 'ideal10'}), 'Десять идеальных'); assert.equal(P.TXT.ru.perfect, 'Идеальный расклад');
  assert.equal(P.say('ru', 'goal', {goal: 'perfect', miss: 'shelf'}), 'Для идеального расклада — без полки'); assert.equal(P.say('ru', 'goal', {goal: 'perfect', miss: 'slot'}), 'Для идеального расклада — без третьего места');
  assert.equal(P.say('en', 'mark', {k: 'ideal'}), 'Perfect deal'); assert.equal(P.say('en', 'goal', {goal: 'perfect', miss: 'shelf'}), 'For a perfect deal: no shelf');
  assert.match(P.TXT.ru.how4v, /Идеальный расклад — три звезды без полки; без неё разбирается любой расклад\.$/); assert.match(P.TXT.en.how4v, /A perfect deal is three stars without the shelf; every deal can be cleared without it\.$/);
});

test('в игре: третье место передаётся в запись победы, событие победы несёт признак, знак на номере подписан для читалок', () => {
  assert.match(src, /h: all\.h, c: all\.c, sec: sc\.sec/);
  assert.match(src, /LOG\.add\('board_win', \{[^\n]*clean, perfect: !!\(v3 && v3\.pf\),/);
  assert.match(src, /\$\{b\.pf \? ', ' \+ t\('perfect'\)\.toLowerCase\(\) : ''\}/); assert.match(src, /\$\{q\.pf \? ', ' \+ t\('perfect'\)\.toLowerCase\(\) : ''\}<\/span>/);
  assert.match(src, /ideal: 'ideal', ideal10: 'ideal10'/);
});
