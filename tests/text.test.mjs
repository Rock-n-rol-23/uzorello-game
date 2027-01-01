import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';

test('словари: ключи совпадают, пустых строк нет, подстановки одни и те же', () => {
  const slots = s => (s.match(/\{\w+\}/g) || []).sort().join();
  assert.deepEqual(Object.keys(PURE.TXT.ru).sort(), Object.keys(PURE.TXT.en).sort());
  assert.deepEqual(Object.keys(PURE.TXT.ru).sort(), Object.keys(PURE.TXT.pt).sort());
  for (const k of Object.keys(PURE.TXT.ru)) { assert.ok(PURE.TXT.ru[k] && PURE.TXT.en[k] && PURE.TXT.pt[k], k); assert.equal(slots(PURE.TXT.ru[k]), slots(PURE.TXT.en[k]), k); assert.equal(slots(PURE.TXT.ru[k]), slots(PURE.TXT.pt[k]), k); assert.ok(!/[а-яё]/i.test(PURE.TXT.en[k]), k); assert.ok(!/[а-яё]/i.test(PURE.TXT.pt[k]), k); }
});
test('тексты ТЗ дословно', () => {
  const T = PURE.TXT.ru;
  assert.equal(T.first, 'Нажмите на две одинаковые светлые плитки. Для победы очистите поле и полку.');
  assert.equal(T.top, 'Сначала уберите плитки сверху'); assert.equal(T.side, 'Освободите левый или правый край'); assert.equal(T.shelfAny, 'Отложите светлую плитку, чтобы освободить место');
  assert.equal(T.noStore, 'Прогресс сохранится только до закрытия страницы'); assert.equal(T.gotToday, 'Сегодняшний узор уже на месте');
  assert.equal(T.how2, 'Проверьте, нет ли плитки сверху. Затем посмотрите налево и направо. Достаточно освободить одну из этих сторон.');
  assert.equal(T.dead, 'Этот путь ведёт в тупик. Вернуться на {n} {moves}?');
});
test('plural: 1 ход, 2 хода, 5 ходов, 11 ходов, 21 ход', () => {
  const f = n => PURE.plural(n, ['ход', 'хода', 'ходов']);
  assert.deepEqual([0, 1, 2, 5, 11, 12, 13, 14, 21, 22, 25, 101, 111, 112].map(f), ['ходов', 'ход', 'хода', 'ходов', 'ходов', 'ходов', 'ходов', 'ходов', 'ход', 'хода', 'ходов', 'ход', 'ходов', 'ходов']);
});
test('счётчик пар: одна пара — «осталась»', () => {
  assert.deepEqual([6, 1, 2, 11, 21, 34].map(n => PURE.say('ru', 'left', {n})), ['Осталось 6 пар', 'Осталась 1 пара', 'Осталось 2 пары', 'Осталось 11 пар', 'Осталась 21 пара', 'Осталось 34 пары']);
  assert.equal(PURE.say('en', 'left', {n: 1}), '1 pair left');
});
test('фразы: одни и те же в обоих языках, для всех рисунков без пропусков', () => {
  assert.deepEqual(Object.keys(PURE.SAY.ru), Object.keys(PURE.SAY.en));
  assert.deepEqual(Object.keys(PURE.SAY.ru), Object.keys(PURE.SAY.pt));
  const N = PURE.WORDS.ru.length; assert.equal(PURE.WORDS.en.length, N); assert.equal(PURE.WORDS.pt.length, N); assert.ok(N === PURE.FACES || N === 24);
  for (const l of ['ru', 'en', 'pt']) for (const k of Object.keys(PURE.SAY[l])) for (let m = 0; m < N; m++) for (const at of ['tl', 'mm', 'br', 'tm', 'mr'])
    { const v = PURE.say(l, k, {a: m, b: m, n: 3, i: 2, of: 3, at, list: [m], st: 'top', text: 'Пример', date: '2026-12-22', win: true, r: m % 5, f: m % 6, k: PURE.MARKS[m % PURE.MARKS.length], to: 2 + m % 2, miss: [['hint', 'mix'], ['ret'], ['easy']][m % 3], goal: ['star', 'panno', 'rank'][m % 3], ch: m % 4, left: 1 + m, id: ['plank', 'oak', 'gzhel', 'khokhloma', 'gorodets'][m % 5], step: PURE.WS_STEPS[m % 28].id, v: m % 3, wins: m, stars: m, points: 100 * m, next: m + 1, seals: m, marks: m, pieces: m, main: m % 2 ? m : null}); assert.ok(v && !/undefined|null|NaN|  /.test(v), l + k + m + ': ' + v); }
});
test('русские падежи: образцы по родам', () => {
  const S = (k, v) => PURE.say('ru', k, v);
  assert.equal(S('shelf', {a: 1, at: 'tl', b: 4}), 'Отложите верхнюю левую ложку на полку. Откроется вторая рыба.');
  assert.equal(S('shelf', {a: 3, at: 'br', b: 5}), 'Отложите нижнего правого петушка на полку. Откроется второе солнце.');
  assert.equal(S('shelf', {a: 5, at: 'mm', b: 10}), 'Отложите среднее солнце на полку. Откроются вторые вишни.'); assert.equal(S('shelf', {a: 30, at: 'tl', b: 38}), 'Отложите верхнего левого коня на полку. Откроется второй кот.');
  assert.equal(S('take', {a: 4}), 'Теперь снимите двух рыб'); assert.equal(S('take', {a: 1}), 'Теперь снимите две ложки');
  assert.equal(S('back', {a: 2}), 'Нажмите на тюльпан на полке и такой же на поле'); assert.equal(S('back', {a: 38}), 'Нажмите на кота на полке и такого же на поле'); assert.equal(S('back', {a: 4}), 'Нажмите на рыбу на полке и такую же на поле');
  assert.equal(S('cover', {a: 6}), 'Посмотрите, что под верхней звездой. Если она накрывает такую же, лучше снять верхнюю сейчас.');
  assert.equal(S('cover', {a: 9}), 'Посмотрите, что под верхним листом. Если он накрывает такой же, лучше снять верхний сейчас.'); assert.equal(S('cover', {a: 3}), 'Посмотрите, что под верхним петушком. Если он накрывает такого же, лучше снять верхнего сейчас.');
  assert.equal(S('firstAward', {b: 18}), 'Первый узор на месте. Завтра в раскладе появится крынка.');
  assert.equal(S('gap', {a: 18, b: 19}), 'Крынка уже на месте. Сегодня можно добавить месяц.'); assert.equal(S('gap', {a: 21, b: 22}), 'Груша уже на месте. Сегодня можно добавить ладью.');
  assert.equal(S('dayWin', {a: 19, n: 3}), 'Месяц на месте · 3 из 7'); assert.equal(S('tomorrow', {b: 20}), 'Завтра — колокол');
});
test('версии рисунков (TL-01, TL-03, MP-07): старая партия называет старые рисунки, новая — новые; семьи и номера прежние', () => {
  const S = (l, a) => PURE.say(l, 'name', {a});
  assert.deepEqual(PURE.ART_NEW, [1, 3, 8, 11, 14, 18, 25, 35, 39, 41, 42]);
  assert.equal(PURE.artOf({}), 1); assert.equal(PURE.artOf({av: 2}), 2); assert.equal(PURE.artOf({av: 9}), 1); assert.equal(PURE.artOf(null), 1);
  assert.equal(PURE.setArt(1), 1);
  assert.deepEqual([1, 8, 11, 25, 35, 39, 41, 42, 3, 14, 18].map(a => S('ru', a)), ['Ключ', 'Сердце', 'Корона', 'Якорь', 'Клевер', 'Сапог', 'Часы', 'Ножницы', 'Птица', 'Дом', 'Кувшин']);
  assert.equal(S('en', 1), 'Key');
  assert.equal(PURE.setArt(2), 2); assert.equal(PURE.setArt(PURE.ART_V), 4);
  assert.deepEqual([1, 8, 11, 25, 35, 39, 41, 42, 3, 14, 18].map(a => S('ru', a)), ['Ложка', 'Земляника', 'Кокошник', 'Коромысло', 'Василёк', 'Валенок', 'Ходики', 'Прялка', 'Петушок', 'Изба', 'Крынка']);
  assert.deepEqual([1, 8, 11, 25, 35, 39, 41, 42, 3, 14, 18].map(a => S('en', a)), ['Spoon', 'Wild strawberry', 'Kokoshnik', 'Yoke', 'Cornflower', 'Felt boot', 'Wall clock', 'Spinning wheel', 'Rooster', 'Log house', 'Clay pot']);
  /* запись партии несёт версию рисунков; запись без неё — старые рисунки */
  const st = PURE.start(PURE.dealLevel(2, 'base')), rec = PURE.packGame({mode: 'main', id: 'a', deck: 'level:2', sil: 1, lvl: 2, av: 2}, st), old = PURE.packGame({mode: 'main', id: 'a', deck: 'level:2', sil: 1, lvl: 2}, st);
  assert.equal(rec.av, 2); assert.equal('av' in old, false);
  assert.equal(PURE.restoreGame(JSON.parse(JSON.stringify(rec))).c.av, 2); assert.equal('av' in PURE.restoreGame(JSON.parse(JSON.stringify(old))).c, false);
});
