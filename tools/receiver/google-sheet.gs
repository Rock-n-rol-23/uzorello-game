/* Приёмник событий «Узорелло» для Google Таблицы (Расширения → Apps Script). Как поставить: docs/events.md, раздел «Куда отправлять».
   Игра шлёт POST {"events":[...]} до 100 штук; повторы приходят, если ответ не дошёл, — их отсекает номер события. */
var COLS = ['id', 'e', 't', 'd', 'u', 'v', 'g', 'map', 'mode', 'n', 'ch', 'form', 'deck', 'size', 'run', 'part', 'of'];
function doPost(req) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('занято');            /* ответ с ошибкой: игра повторит позже */
  try {
    var body = JSON.parse(req.postData.contents), list = Array.isArray(body.events) ? body.events.slice(0, 200) : [];
    var book = SpreadsheetApp.getActiveSpreadsheet(), sheet = book.getSheetByName('events') || book.insertSheet('events');
    if (!sheet.getLastRow()) sheet.appendRow(COLS.concat('data'));
    /* повторы бывают только у недавних пачек: сверяются последние 5000 строк */
    var last = sheet.getLastRow(), from = Math.max(2, last - 4999), seen = {};
    if (last >= 2) sheet.getRange(from, 1, last - from + 1, 1).getValues().forEach(function (r) { seen[r[0]] = 1; });
    var rows = [];
    list.forEach(function (e) {
      if (!e || typeof e.id !== 'string' || typeof e.e !== 'string' || seen[e.id]) return;
      seen[e.id] = 1;
      var rest = {};
      Object.keys(e).forEach(function (k) { if (COLS.indexOf(k) < 0) rest[k] = e[k]; });
      rows.push(COLS.map(function (k) { return cell(e[k]); }).concat(cell(JSON.stringify(rest))));
    });
    if (rows.length) sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, COLS.length + 1).setValues(rows);
    return ContentService.createTextOutput(JSON.stringify({ ok: true, saved: rows.length })).setMimeType(ContentService.MimeType.JSON);
  } finally { lock.releaseLock(); }
}
/* чужая строка не должна стать формулой таблицы */
function cell(v) { if (v == null) return ''; if (typeof v !== 'string') return v; v = v.slice(0, 2000); return /^[=+\-@\t\r]/.test(v) ? "'" + v : v; }
