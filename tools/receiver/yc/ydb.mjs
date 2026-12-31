/* Тонкий слой между core.mjs и YDB. client — QueryClient из @ydbjs/query/client, V — классы значений из @ydbjs/value.
   Таблицы создаёт schema.yql. */
import { TEXT_COLUMNS } from './core.mjs';

export const SQL = {
  hits: 'DECLARE $us AS List<Utf8>; SELECT u, hits FROM rate_limits WHERE u IN $us;',
  setHits: 'DECLARE $rows AS List<Struct<hits:Utf8,u:Utf8>>; DECLARE $at AS Timestamp; UPSERT INTO rate_limits SELECT u, hits, $at AS updated_at FROM AS_TABLE($rows);',
  known: table => `DECLARE $ids AS List<Utf8>; SELECT id FROM ${table} WHERE id IN $ids;`,
  insert: table => `DECLARE $rows AS List<Struct<${['d:Utf8', 'e:Utf8', 'extra:Utf8', 'id:Utf8', 't:Int64', 'u:Utf8', ...TEXT_COLUMNS.map(k => k + ':Utf8?')].sort().join(',')}>>; DECLARE $at AS Timestamp;
UPSERT INTO ${table} SELECT id, e, u, t, d, ${TEXT_COLUMNS.join(', ')}, CAST(extra AS Json) AS extra, $at AS received_at FROM AS_TABLE($rows);`,
  addWins: `DECLARE $rows AS List<Struct<deck:Utf8,form:Utf8,rules_version:Utf8,sec_from:Uint32,wins:Uint64>>;
UPSERT INTO win_hist SELECT r.deck AS deck, r.form AS form, r.rules_version AS rules_version, r.sec_from AS sec_from, r.wins + COALESCE(h.wins, 0ul) AS wins
FROM AS_TABLE($rows) AS r LEFT JOIN win_hist AS h ON h.deck = r.deck AND h.form = r.form AND h.rules_version = r.rules_version AND h.sec_from = r.sec_from;`,
  /* рейтинг: попытки, решения и отпечатки журналов живут 90 дней; результаты зачёта (day_results) не чистятся.
     Таблица дня читается по индексу by_rank (d, rk): верх — первые строки, место — счётчики более быстрых отрезков времени (day_slots)
     плюс счёт строк своего отрезка по индексу. Число участников — сумма счётчиков. Ни один запрос не читает все строки даты */
  decision: 'DECLARE $u AS Utf8; DECLARE $a AS Utf8; SELECT body FROM rate_decisions WHERE u = $u AND attempt = $a;',
  setDecision: 'DECLARE $u AS Utf8; DECLARE $a AS Utf8; DECLARE $body AS Utf8; DECLARE $at AS Timestamp; UPSERT INTO rate_decisions (u, attempt, body, created_at) VALUES ($u, $a, $body, $at);',
  attempts: 'DECLARE $d AS Utf8; DECLARE $u AS Utf8; SELECT attempt, t0, state, deal, build FROM rate_attempts WHERE d = $d AND u = $u;',
  setAttempt: 'DECLARE $d AS Utf8; DECLARE $u AS Utf8; DECLARE $a AS Utf8; DECLARE $t0 AS Int64; DECLARE $state AS Utf8; DECLARE $deal AS Utf8; DECLARE $build AS Utf8; DECLARE $at AS Timestamp; UPSERT INTO rate_attempts (d, u, attempt, t0, state, deal, build, updated_at) VALUES ($d, $u, $a, $t0, $state, $deal, $build, $at);',
  day: 'DECLARE $d AS Utf8; DECLARE $u AS Utf8; SELECT alias, time_ms, score FROM day_results WHERE d = $d AND u = $u;',
  addDay: 'DECLARE $d AS Utf8; DECLARE $u AS Utf8; DECLARE $alias AS Utf8; DECLARE $t AS Int64; DECLARE $s AS Int64; DECLARE $rk AS Int64; DECLARE $a AS Utf8; DECLARE $at AS Timestamp; UPSERT INTO day_results (d, u, alias, time_ms, score, rk, attempt, finished_at) VALUES ($d, $u, $alias, $t, $s, $rk, $a, $at);',
  /* счётчик отрезка времени: читает и пишет свою строку одним запросом. Одновременные финиши спорят, только когда попали в один отрезок */
  bumpDay: `DECLARE $rows AS List<Struct<d:Utf8,slot:Uint32,delta:Int64>>;
UPSERT INTO day_slots SELECT r.d AS d, r.slot AS slot, COALESCE(t.n, CAST(0 AS Int64)) + r.delta AS n FROM AS_TABLE($rows) AS r LEFT JOIN day_slots AS t ON t.d = r.d AND t.slot = r.slot;`,
  daySlots: 'DECLARE $d AS Utf8; SELECT slot, n FROM day_slots WHERE d = $d ORDER BY slot;',
  dayLog: 'DECLARE $d AS Utf8; DECLARE $h AS Utf8; SELECT u FROM day_logs WHERE d = $d AND h = $h;',
  setDayLog: 'DECLARE $d AS Utf8; DECLARE $h AS Utf8; DECLARE $u AS Utf8; DECLARE $at AS Timestamp; UPSERT INTO day_logs (d, h, u, created_at) VALUES ($d, $h, $u, $at);',
  dayTop: n => `DECLARE $d AS Utf8; SELECT u, alias, time_ms, score FROM day_results VIEW by_rank WHERE d = $d ORDER BY d, rk, u LIMIT ${whole(n)};`,
  dayBefore: 'DECLARE $d AS Utf8; DECLARE $lo AS Int64; DECLARE $rk AS Int64; DECLARE $hi AS Int64; SELECT COUNT_IF(rk < $rk) AS ahead, COUNT(*) AS c FROM day_results VIEW by_rank WHERE d = $d AND rk >= $lo AND rk < $hi;',
  dayTimes: (from, n) => `DECLARE $d AS Utf8; DECLARE $lo AS Int64; SELECT time_ms FROM day_results VIEW by_rank WHERE d = $d AND rk >= $lo ORDER BY d, rk, u LIMIT ${whole(n)} OFFSET ${whole(from)};`,
  level: 'DECLARE $k AS Utf8; DECLARE $u AS Utf8; SELECT time_ms, score FROM level_best WHERE k = $k AND u = $u;',
  setLevel: 'DECLARE $k AS Utf8; DECLARE $u AS Utf8; DECLARE $t AS Int64; DECLARE $s AS Int64; DECLARE $at AS Timestamp; UPSERT INTO level_best (k, u, time_ms, score, updated_at) VALUES ($k, $u, $t, $s, $at);',
  bumpLevel: `DECLARE $rows AS List<Struct<k:Utf8,slot:Uint32,delta:Int64>>;
UPSERT INTO level_slots SELECT r.k AS k, r.slot AS slot, COALESCE(t.n, CAST(0 AS Int64)) + r.delta AS n FROM AS_TABLE($rows) AS r LEFT JOIN level_slots AS t ON t.k = r.k AND t.slot = r.slot;`,
  levelSlots: 'DECLARE $k AS Utf8; SELECT slot, n FROM level_slots WHERE k = $k ORDER BY slot;',
  levelRange: 'DECLARE $k AS Utf8; DECLARE $lo AS Int64; DECLARE $t AS Int64; SELECT COUNT(*) AS c FROM level_best VIEW by_time WHERE k = $k AND time_ms >= $lo AND time_ms <= $t;',
  levelTimes: (from, n) => `DECLARE $k AS Utf8; DECLARE $lo AS Int64; SELECT time_ms FROM level_best VIEW by_time WHERE k = $k AND time_ms >= $lo ORDER BY k, time_ms, u LIMIT ${whole(n)} OFFSET ${whole(from)};`,
};
/* число строк в тексте запроса: только целое неотрицательное */
function whole(n) { if (!Number.isInteger(n) || n < 0 || n > 1e9) throw new Error('не число строк'); return n; }
const TABLES = new Set(['events', 'events_test']);

export function ydbStore(client, V) {
  const utf = s => new V.Utf8(s), list = (l, f) => new V.List(...l.map(f)), stamp = ms => new V.Timestamp(new Date(ms));
  const maybe = s => new V.Optional(s === null ? null : utf(s), new V.Utf8Type());
  const table = t => { if (!TABLES.has(t)) throw new Error('нет такой таблицы'); return t; };
  const i64 = n => new V.Int64(BigInt(n)), num = v => (v == null ? null : Number(v));
  const api = tx => {
    const rows = async (sql, p) => (await tx.execute(sql, p)).resultSets[0]?.rows ?? [];
    return {
      hits: async us => new Map((await rows(SQL.hits, { us: list(us, utf) })).map(r => [r.u, JSON.parse(r.hits)])),
      setHits: async (m, at) => { await tx.execute(SQL.setHits, { rows: list([...m], ([u, l]) => new V.Struct({ u: utf(u), hits: utf(JSON.stringify(l)) })), at: stamp(at) }); },
      known: async (t, ids) => new Set((await rows(SQL.known(table(t)), { ids: list(ids, utf) })).map(r => r.id)),
      insert: async (t, l, at) => {
        const row = r => new V.Struct({ id: utf(r.id), e: utf(r.e), u: utf(r.u), t: new V.Int64(BigInt(r.t)), d: utf(r.d), extra: utf(r.extra), ...Object.fromEntries(TEXT_COLUMNS.map(k => [k, maybe(r[k])])) });
        await tx.execute(SQL.insert(table(t)), { rows: list(l, row), at: stamp(at) });
      },
      addWins: async l => { await tx.execute(SQL.addWins, { rows: list(l, r => new V.Struct({ deck: utf(r.deck), form: utf(r.form), rules_version: utf(r.rules_version), sec_from: new V.Uint32(r.sec_from), wins: new V.Uint64(BigInt(r.wins)) })) }); },
      decision: async (u, a) => (await rows(SQL.decision, { u: utf(u), a: utf(a) }))[0]?.body ?? null,
      setDecision: async (u, a, body, at) => { await tx.execute(SQL.setDecision, { u: utf(u), a: utf(a), body: utf(body), at: stamp(at) }); },
      attempts: async (d, u) => (await rows(SQL.attempts, { d: utf(d), u: utf(u) })).map(r => ({ attempt: r.attempt, t0: num(r.t0), state: r.state, deal: r.deal, build: r.build || '' })),
      setAttempt: async (r, at) => { await tx.execute(SQL.setAttempt, { d: utf(r.d), u: utf(r.u), a: utf(r.attempt), t0: i64(r.t0), state: utf(r.state), deal: utf(r.deal), build: utf(r.build || ''), at: stamp(at) }); },
      day: async (d, u) => { const r = (await rows(SQL.day, { d: utf(d), u: utf(u) }))[0]; return r ? { alias: r.alias, time: num(r.time_ms), score: num(r.score) } : null; },
      /* счётчик читает и пишет свою таблицу одним запросом; он идёт первым из записей */
      addDay: async (r, at) => {
        await tx.execute(SQL.bumpDay, { rows: list([r], x => new V.Struct({ d: utf(x.d), slot: new V.Uint32(x.slot), delta: i64(1) })) });
        await tx.execute(SQL.addDay, { d: utf(r.d), u: utf(r.u), alias: utf(r.alias), t: i64(r.time), s: i64(r.score), rk: i64(r.rk), a: utf(r.attempt), at: stamp(at) });
      },
      dayLog: async (d, h) => (await rows(SQL.dayLog, { d: utf(d), h: utf(h) }))[0]?.u ?? null,
      setDayLog: async (d, h, u, at) => { await tx.execute(SQL.setDayLog, { d: utf(d), h: utf(h), u: utf(u), at: stamp(at) }); },
      daySlots: async d => (await rows(SQL.daySlots, { d: utf(d) })).map(r => [num(r.slot), num(r.n)]),
      dayTop: async (d, n) => (await rows(SQL.dayTop(n), { d: utf(d) })).map(r => ({ u: r.u, alias: r.alias, time: num(r.time_ms), score: num(r.score) })),
      dayBefore: async (d, lo, rk, hi) => { const r = (await rows(SQL.dayBefore, { d: utf(d), lo: i64(lo), rk: i64(rk), hi: i64(hi) }))[0] || {}; return { ahead: num(r.ahead ?? 0) || 0, le: num(r.c ?? 0) || 0 }; },
      dayTimes: async (d, lo, from, n) => (await rows(SQL.dayTimes(from, n), { d: utf(d), lo: i64(lo) })).map(r => num(r.time_ms)),
      level: async (k, u) => { const r = (await rows(SQL.level, { k: utf(k), u: utf(u) }))[0]; return r ? { time: num(r.time_ms), score: num(r.score) } : null; },
      setLevel: async (r, at, move) => {
        const l = [[move.add, 1], [move.drop, -1]].filter(x => x[0] != null);
        if (l.length) await tx.execute(SQL.bumpLevel, { rows: list(l, ([slot, by]) => new V.Struct({ k: utf(r.k), slot: new V.Uint32(slot), delta: i64(by) })) });
        await tx.execute(SQL.setLevel, { k: utf(r.k), u: utf(r.u), t: i64(r.time), s: i64(r.score), at: stamp(at) });
      },
      levelSlots: async k => (await rows(SQL.levelSlots, { k: utf(k) })).map(r => [num(r.slot), num(r.n)]),
      levelRange: async (k, lo, t) => num((await rows(SQL.levelRange, { k: utf(k), lo: i64(lo), t: i64(t) }))[0]?.c ?? 0) || 0,
      levelTimes: async (k, lo, from, n) => (await rows(SQL.levelTimes(from, n), { k: utf(k), lo: i64(lo) })).map(r => num(r.time_ms)),
    };
  };
  return {
    /* повтор безопасен: номера событий и решения сверяются внутри той же транзакции */
    transaction: (fn, { signal } = {}) => client.retryTransaction({ idempotent: true, isolation: 'serializableReadWrite', signal }, tx => fn(api(tx))),
    /* подсчёты таблицы: снимок только для чтения — без блокировок, с записями не спорит */
    read: (fn, { signal } = {}) => client.retryTransaction({ idempotent: true, isolation: 'snapshotReadOnly', signal }, tx => fn(api(tx))),
  };
}

/* подключение живёт, пока жив экземпляр функции */
export async function connect(connection) {
  const [{ Driver }, { QueryClient }, { MetadataCredentialsProvider }, prim, { List }, { Struct }, { Optional }] = await Promise.all([
    import('@ydbjs/core'), import('@ydbjs/query/client'), import('@ydbjs/auth/metadata'), import('@ydbjs/value/primitive'), import('@ydbjs/value/list'), import('@ydbjs/value/struct'), import('@ydbjs/value/optional')]);
  const driver = new Driver(connection, { credentialsProvider: new MetadataCredentialsProvider(), 'ydb.sdk.ready_timeout_ms': 7000 });
  try { await driver.ready(AbortSignal.timeout(7000)); } catch (e) { driver.close(); throw e; }
  return ydbStore(new QueryClient(driver, { poolOptions: { maxSize: 5 } }), { ...prim, List, Struct, Optional });
}
