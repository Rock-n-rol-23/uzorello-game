/* Точка входа Yandex Cloud Functions: index.handler. Файл в CommonJS, как в примерах Яндекса; остальное подгружается через import().
   Переменные окружения: YDB_CONNECTION, ALLOWED_ORIGINS (через пробел), RATE_PER_MINUTE (по умолчанию 30),
   RATING=1 — включить маршруты рейтинга (start, result, board, norm); таблицы для них — вторая половина schema.yql. */
let receiver = null, store = null;

async function make() {
  const [{ createReceiver }, { connect }, { createRating }, { pureLoader }] = await Promise.all([import('./core.mjs'), import('./ydb.mjs'), import('./rating.mjs'), import('./pures.mjs')]);
  const perMinute = Number(process.env.RATE_PER_MINUTE) || 30;
  /* база нужна только для записи: отказы 400, 403, 405 её не трогают. Не подключились — следующий запрос пробует заново */
  const open = () => (store ??= connect(process.env.YDB_CONNECTION).catch(e => { store = null; throw e; }));
  const base = { transaction: async (fn, o) => (await open()).transaction(fn, o), read: async (fn, o) => (await open()).read(fn, o) };
  return createReceiver({
    origins: (process.env.ALLOWED_ORIGINS || '').split(/[\s,]+/).filter(Boolean),
    perMinute, store: base,
    /* рейтинг включается переменной RATING=1: без неё функция только принимает события, как раньше */
    rating: process.env.RATING === '1' ? createRating({ store: base, pures: pureLoader(), perMinute }) : null,
  });
}

module.exports.handler = async event => {
  receiver ??= make().catch(e => { receiver = null; throw e; });
  return (await receiver)(event);
};
