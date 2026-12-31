/* Приёмник для Google Таблицы исполняется здесь на поддельной таблице: повторы, чужие записи, формулы */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src = readFileSync(new URL('../tools/receiver/google-sheet.gs', import.meta.url), 'utf8');
function make(free = true) {
  const rows = [], sheet = {getLastRow: () => rows.length, appendRow: r => rows.push(r), getRange: (r, c, h, w) => ({getValues: () => rows.slice(r - 1, r - 1 + h).map(q => q.slice(c - 1, c - 1 + w)), setValues: v => { assert.equal(v.length, h); v.forEach((q, i) => { assert.equal(q.length, w); rows[r - 1 + i] = q; }); }})};
  let have = null, released = 0;
  const post = new Function('LockService', 'SpreadsheetApp', 'ContentService', src + ';return doPost;')({getScriptLock: () => ({tryLock: () => free, releaseLock: () => released++})}, {getActiveSpreadsheet: () => ({getSheetByName: () => have, insertSheet: () => (have = sheet)})}, {MimeType: {JSON: 'j'}, createTextOutput: s => ({setMimeType: () => JSON.parse(s)})});
  return {rows, post: events => post({postData: {contents: JSON.stringify({events})}}), released: () => released};
}
test('приёмник: пачка пишется строками, повтор той же пачки ничего не добавляет', () => {
  const m = make(), l = [{id: 'a', e: 'board_win', n: 7, score: 540, stars: 3}, {id: 'b', e: 'score', n: 7}];
  assert.equal(m.post(l).saved, 2); assert.equal(m.post(l).saved, 0); assert.equal(m.post([...l, {id: 'c', e: 'undo'}]).saved, 1);
  assert.equal(m.rows.length, 4); assert.deepEqual(JSON.parse(m.rows[1].at(-1)), {score: 540, stars: 3}); assert.equal(m.released(), 3);
});
test('приёмник: чужие записи отброшены, строка не становится формулой, занятая таблица отвечает ошибкой', () => {
  const m = make(); assert.equal(m.post([null, 5, {id: 1, e: 'x'}, {id: 'z'}, {id: 'q', e: 'x', deck: '=IMPORTXML("http://x")'}]).saved, 1);
  assert.equal(m.rows[1][12], '\'=IMPORTXML("http://x")'); assert.throws(() => make(false).post([]), /занято/);
});
