/* Этапы 4А–4В ТЗ 3.2: лимит возвратов, кандидат карты 4 для №6–10, правила класса с проигрышем и лёгкой попыткой.
   Всё это проверки на живых игроках и по умолчанию выключено: контрольное поведение обязано совпадать со сборкой 21ab958 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {PURE as P} from './pure.mjs';

const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const read = f => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const print = (n, form, ver) => createHash('sha256').update(JSON.stringify(P.dealParts(n, form, ver ? {ver} : {}).map(q => [q.deck, q.sil, q.form, q.faces]))).digest('hex').slice(0, 16);
const PILOT = [6, 7, 8, 9, 10];

test('контроль: раздачи №1–72 в обеих формах — те же, что в сборке 21ab958 (отпечатки), имена раздач карты 3 прежние', () => {
  const was = read('./fixtures/deals-21ab958.json');
  assert.equal(Object.keys(was).length, 125);
  for (const key of Object.keys(was)) { const [n, form] = key.split(':'); assert.equal(print(+n, form), was[key], 'раздача изменилась: №' + key); }
  for (let n = 3; n <= 72; n++) for (const v of P.mapLevel(n).variants) for (const q of P.dealParts(n, v.form)) assert.match(q.deck, /^m3:/, '№' + n);
  assert.equal(P.MAP_V, 3);
});

test('RK-17: проверки 4А, 4Б и 4В описаны отдельно и выключены — без адресной строки все играют в контроле', () => {
  for (const id of ['returns', 'deals', 'klass']) assert.match(src, new RegExp('\\n  ' + id + ": \\{ ver: 1, on: false, arms: \\{ a: 1, b: 1 \\}, off: 'a' \\},"), id);
  assert.equal(P.helpRules({n: 6}), null);
  assert.equal(P.helpRules({n: 6, returns: 'a', klass: 'a'}), null);
  for (let n = 1; n <= 60; n++) assert.equal(P.mapFor(n), 3);
});

test('MP-04: карта 4 раздаётся только на №6–10 и только в варианте Б; остальные номера и прежняя карта 2 не меняются', () => {
  for (let n = 1; n <= 70; n++) {
    assert.equal(P.mapFor(n, 3, 'b'), PILOT.includes(n) ? 4 : 3, '№' + n);
    assert.equal(P.mapFor(n, 3, 'a'), 3);
    assert.equal(P.mapFor(n, 2, 'b'), 2);
  }
});

test('MP-04, Q-05: строки карты 4 — те, что подобрал инструмент; размеры 68, 60, 72, 76, 72; класс, полка, силуэт и число узоров как в карте 3', () => {
  const rows = read('../docs/wv/candidates-6-10.json').rows, sizes = {6: 68, 7: 60, 8: 72, 9: 76, 10: 72};
  assert.deepEqual(rows.map(r => r.n), PILOT);
  for (const r of rows) {
    const a = P.mapLevel(r.n, 3), b = P.mapLevel(r.n, 4), line = JSON.parse(r.line);
    assert.deepEqual([b.cls, +b.hard, b.variants.map(v => [v.form, v.list])], line, '№' + r.n);
    assert.deepEqual([b.cls, b.hard, b.cap, b.variants.map(v => [v.form, v.parts, v.list.map(p => p.slice(0, 2))])], [a.cls, a.hard, a.cap, a.variants.map(v => [v.form, v.parts, v.list.map(p => p.slice(0, 2))])]);
    for (const v of b.variants) {
      const [q] = P.dealParts(r.n, v.form, {ver: 4});
      assert.match(q.deck, /^m4:/); assert.equal(q.faces.length, sizes[r.n], '№' + r.n + ' ' + v.form);
      assert.notEqual(print(r.n, v.form, 4), print(r.n, v.form), 'раздача карты 4 совпала с картой 3');
    }
  }
  for (const n of [3, 4, 5, 11, 12, 30, 60, 65]) for (const v of P.mapLevel(n, 4).variants) assert.deepEqual(P.mapLevel(n, 4).variants, P.mapLevel(n, 3).variants, '№' + n);
});

test('Q-05: у каждой публикуемой раздачи карты 4 в обеих формах есть решение — записанное при раздаче и найденное решателем с двумя местами', () => {
  for (const n of PILOT) for (const v of P.mapLevel(n, 4).variants) {
    const [q] = P.dealParts(n, v.form, {ver: 4}), d = P.dealMap(v.list[0], v.form, '', 4);
    let s = P.startPart(q, 2);
    for (const [a, b] of d.solution) s = P.pair(s, a, b);
    assert.ok(P.cleared(s), 'записанное решение не разбирает №' + n + ' ' + v.form);
    assert.equal(P.solve(P.startPart(q, 2), 60000).status, 'solved', '№' + n + ' ' + v.form);
  }
});

test('MP-07: партия карты 4 читается обратно со своей раздачей, правилами помощи и отметками попытки; чужие правила отбрасываются', () => {
  const [q] = P.dealParts(6, 'tall', {ver: 4}), hr = P.helpRules({n: 6, cls: 1, klass: 'b'});
  let s = P.startPart(q, 2); const m = P.solve(s, 60000).moves.slice(0, 3);
  for (const x of m) s = x.t === 'pair' ? P.pair(s, x.a, x.b) : P.shelve(s, x.a);
  const back = P.restoreGame(JSON.parse(JSON.stringify(P.packGame({mode: 'main', id: 'p1', deck: q.deck, sil: q.sil, lvl: 6, ms: 5, r: 1, hr, ls: 1}, s))));
  assert.equal(back.c.deck, q.deck); assert.equal(P.verOf(back.c.deck), 4);
  assert.deepEqual(back.c.hr, hr); assert.equal(back.c.ls, 1); assert.equal(back.c.r, 1);
  assert.deepEqual(P.moves(back.state), P.moves(s));
  const easy = P.restoreGame(JSON.parse(JSON.stringify(P.packGame({mode: 'main', id: 'p2', deck: q.deck, sil: q.sil, lvl: 6, ms: 0, easy: 1, hr: P.helpRules({easy: true})}, {...P.startPart(q, 3)}))));
  assert.equal(easy.c.easy, 1); assert.deepEqual(easy.c.hr, {id: 'easy', cap: 3}); assert.equal(easy.state.cap, 3);
  const odd = P.packGame({mode: 'main', id: 'p3', deck: q.deck, sil: q.sil, lvl: 6, ms: 0, hr: {id: 'zzz', lim: {r: 1}}}, P.startPart(q, 2));
  assert.equal(P.restoreGame(JSON.parse(JSON.stringify(odd))).c.hr, undefined);
  assert.deepEqual(P.readHelp({id: 'class', cap: 9, lim: {r: -1, f: 1, h: 'x', z: 3}}), {id: 'class', lim: {f: 1}});
  assert.equal(P.packGame({mode: 'main', id: 'p4', deck: q.deck, sil: q.sil, lvl: 6, ms: 0}, P.startPart(q, 2)).hr, undefined, 'у партии без правил поля нет: запись контроля прежняя');
});

test('RK-03, 4А: в варианте Б на №6–10 два возврата на расклад, остальная помощь без счёта; вне №6–10 правил нет', () => {
  for (let n = 1; n <= 20; n++) assert.deepEqual(P.helpRules({n, returns: 'b'}), PILOT.includes(n) ? {id: 'ret2', lim: {r: 2}} : null, '№' + n);
  const hr = P.helpRules({n: 7, returns: 'b'});
  assert.deepEqual(P.helpLeft(hr, {r: 0, f: 5, h: 9}), {r: 2, f: null, h: null});
  assert.deepEqual(P.helpLeft(hr, {r: 1}), {r: 1, f: null, h: null});
  assert.deepEqual(P.helpLeft(hr, {r: 5}), {r: 0, f: null, h: null}, 'остаток не уходит ниже нуля');
  assert.deepEqual(P.helpLeft(null, {r: 5, f: 5, h: 5}), {r: null, f: null, h: null});
});

test('§4.2, 4В: запас по классу — лёгкий 3/1/3, средний 2/1/2, трудный 1/0/1 с одним местом, испытание без помощи; №10 — два места, один возврат, одна подсказка', () => {
  const k = (n, cls) => P.helpRules({n, cls, klass: 'b'});
  assert.deepEqual(k(7, 0), {id: 'class', cap: 2, lim: {r: 3, f: 1, h: 3}});
  assert.deepEqual(k(6, 1), {id: 'class', cap: 2, lim: {r: 2, f: 1, h: 2}});
  assert.deepEqual(k(9, 2), {id: 'class', cap: 1, lim: {r: 1, f: 0, h: 1}});
  assert.deepEqual(k(9, 3), {id: 'class', cap: 1, lim: {r: 0, f: 0, h: 0}});
  assert.deepEqual(k(10, 2), {id: 'class', cap: 2, lim: {r: 1, f: 0, h: 1}});
  assert.equal(k(5, 1), null); assert.equal(k(11, 1), null);
  assert.deepEqual(P.helpRules({n: 6, cls: 1, klass: 'b', returns: 'b'}).id, 'class', 'правила класса главнее лимита возвратов');
  for (const n of PILOT) assert.deepEqual(k(n, P.mapLevel(n).cls).cap, 2, 'на №6–10 карты 3 два места, третьего нет');
  assert.deepEqual(P.helpRules({n: 30, easy: true}), {id: 'easy', cap: 3});
  assert.deepEqual(P.helpLeft(P.helpRules({n: 6, easy: true}), {r: 9, f: 9, h: 9}), {r: null, f: null, h: null});
});

test('RK-04, Q-41: запас общий на все поля — расход первого поля вычтен на втором; один возврат из тупика на три хода — один расход', () => {
  const hr = P.helpRules({n: 6, cls: 1, klass: 'b'}), tally = parts => ({r: parts.reduce((a, q) => a + q.r, 0), f: parts.reduce((a, q) => a + q.f, 0), h: parts.reduce((a, q) => a + q.h, 0)});
  const s = P.startPart(P.dealParts(6, 'tall')[0], 2);
  const one = P.partResult(s, {r: 1, u: 3, h: 1}), two = P.partResult(s, {r: 0, u: 0, h: 0});
  assert.equal(one.r, 1); assert.equal(one.u, 3);
  assert.deepEqual(P.helpLeft(hr, tally([one, two])), {r: 1, f: 1, h: 1});
  assert.deepEqual(P.helpLeft(hr, tally([one, P.partResult(s, {r: 1, u: 1, xf: 1})])), {r: 0, f: 0, h: 1});
});

test('RK-10, Q-07, Q-08, Q-39, Q-40: проигрыш — только по правилам класса и только когда нет ни возврата, ни перемешивания, ни спасающего места', () => {
  const cls = P.helpRules({n: 6, cls: 1, klass: 'b'}), ret = P.helpRules({n: 6, returns: 'b'}), easy = P.helpRules({easy: true}), none = {r: 0, f: 0, h: 0};
  assert.equal(P.lostNow({hr: cls, stuck: true, left: none, undo: true}), true, 'Q-08');
  assert.equal(P.lostNow({hr: cls, dead: true, left: none, undo: true}), true);
  assert.equal(P.lostNow({hr: cls, stuck: true, left: {r: 0, f: 1, h: 0}, undo: true}), false, 'Q-07: перемешивание в запасе');
  assert.equal(P.lostNow({hr: cls, stuck: true, left: {r: 1, f: 0, h: 0}, undo: true}), false, 'возврат в запасе');
  assert.equal(P.lostNow({hr: cls, dead: true, left: {r: 1, f: 0, h: 0}, undo: false}), true, 'возврат есть, но отматывать нечего');
  assert.equal(P.lostNow({hr: cls, stuck: true, left: none, undo: true, slot: true}), false, 'место спасает');
  assert.equal(P.lostNow({hr: cls, left: none, undo: true}), false, 'Q-40: решатель не уверен (не dead и не stuck) — не проигрыш');
  assert.equal(P.lostNow({hr: cls, stuck: true, left: {r: 0, f: 0, h: 2}, undo: true}), true, 'подсказка тупик не спасает');
  assert.equal(P.lostNow({hr: ret, stuck: true, left: {r: 0, f: null, h: null}, undo: true}), false, 'Q-39: в 4А поражения нет');
  assert.equal(P.lostNow({hr: easy, stuck: true, left: {r: null, f: null, h: null}, undo: true}), false);
  assert.equal(P.lostNow({hr: null, stuck: true, left: none, undo: true}), false, 'контроль');
});

test('RK-11, RK-15: серия проигрышей считается по номеру; другой номер начинает её заново', () => {
  let v = '';
  assert.equal(P.lostRead(v, 6), 0);
  v = P.lostNote(v, 6); assert.equal(v, '6:1'); assert.equal(P.lostRead(v, 6), 1);
  v = P.lostNote(v, 6); assert.equal(P.lostRead(v, 6), 2);
  assert.equal(P.lostRead(v, 7), 0);
  v = P.lostNote(v, 7); assert.equal(v, '7:1');
  assert.equal(P.lostRead('6:x', 6), 0); assert.equal(P.lostRead(undefined, 6), 0);
});

test('RK-11, Q-09: лёгкая победа — одна звезда и следующий номер; рекорда, очков звания и печати нет; обычный повтор их даёт', () => {
  const sc = P.score({rv: 4, easy: true, n: 10, pairs: 36, ser: 3, h: 0, s: 0, f: 0, r: 0, ms: 60000, cls: 2});
  assert.equal(sc.stars, 1); assert.deepEqual(sc.miss, ['easy']);
  const pr = P.newProgress ? P.newProgress() : P.readProgress(null);
  const r = P.recordWin(pr, {mode: 'main', n: 10, p: sc.total, stars: sc.stars, rv: 4, easy: 1, r: 0, s: 0, f: 0, h: 0, sec: 60, norm: 100, pairs: 36, most: 3, date: '2026-12-24', panno: 0});
  assert.equal(r.pr.best[10].s, 1); assert.equal(r.pr.best[10].p, 0, 'зачётного результата нет'); assert.equal(P.points(r.pr), P.points(pr), 'очков звания нет');
  assert.equal(r.pr.next, 11); assert.equal(r.first, true);
  assert.equal(P.isHard({mode: 'main', lvl: 10, deck: P.dealParts(10, 'tall')[0].deck, easy: 1}), false, 'печать за лёгкую попытку не положена');
  assert.equal(P.isHard({mode: 'main', lvl: 10, deck: P.dealParts(10, 'tall')[0].deck}), true);
  const again = P.recordWin(r.pr, {mode: 'again', n: 10, p: 900, stars: 3, rv: 4, r: 0, s: 0, f: 0, h: 0, sec: 60, norm: 100, pairs: 36, most: 3, date: '2026-12-25', panno: 0});
  assert.equal(again.pr.best[10].s, 3); assert.equal(again.pr.best[10].p, 900); assert.ok(P.points(again.pr) > P.points(r.pr));
});

test('AN-04: итог победы называет режим помощи', () => {
  assert.equal(P.winFacts({r: 0}, {}).help_mode, 'free');
  assert.equal(P.winFacts({r: 1, u: 3}, {help: 'ret2', tries: 2, stars: 2}).help_mode, 'ret2');
  assert.deepEqual(P.winFacts({r: 1, u: 3}, {help: 'class', tries: 2, stars: 2}), {attempt: 2, no_returns: false, returns: 1, steps_rewound: 3, max_series: 0, stars: 2, help_mode: 'class'});
});

test('слова проверок есть на обоих языках, запрещённого слова в них нет', () => {
  for (const k of ['limRet', 'limClass', 'limClass0', 'retCost', 'retNone', 'deadNo', 'leftN', 'lostT', 'lostStuck', 'lostDead', 'lostAgain', 'lostUsual', 'easyGo', 'easyWhy', 'easyOn'])
    for (const l of ['ru', 'en']) { assert.equal(typeof P.TXT[l][k], 'string', l + '.' + k); assert.ok(P.TXT[l][k].length > 3); assert.ok(!/израз/i.test(P.TXT[l][k])); }
  assert.equal(P.TXT.ru.lostT, 'Расклад не сложился');
  assert.equal(P.TXT.ru.limRet, 'У вас два возврата на расклад. Отмена тоже тратит возврат');
});
