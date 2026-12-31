/* Хранилище в памяти для тестов: та же договорённость, что у ydb.mjs. Транзакции идут по одной, сбой откатывает всё.
   Счётчики отрезков (daySlots, levelSlots) ведутся отдельными записями, как в облаке, а не пересчётом строк: расхождение увидит тест.
   reads — сколько строк таблиц зачёта и счётчиков прочитали подсчёты: по нему тесты следят, что запрос не читает всю дату. */
export function memoryStore() {
  const TABLES = ['events', 'events_test', 'rate', 'wins', 'decisions', 'attempts', 'days', 'levels', 'daySlots', 'levelSlots', 'dayLogs'];
  const s = { ...Object.fromEntries(TABLES.map(t => [t, new Map()])), fail: null, reads: 0 };
  const byRk = (a, b) => a.rk - b.rk || (a.u < b.u ? -1 : 1);
  const add = (m, k, by) => m.set(k, (m.get(k) || 0) + by);
  const slots = (m, x) => { const l = [...m].filter(([k]) => k.startsWith(x + '|')).map(([k, n]) => [+k.slice(x.length + 1), n]).sort((a, b) => a[0] - b[0]); s.reads += l.length; return l; };
  let queue = Promise.resolve();
  const api = d => {
    const day = x => [...d.days.values()].filter(r => r.d === x), lvl = k => [...d.levels.values()].filter(r => r.k === k);
    return {
      hits: async us => new Map(us.filter(u => d.rate.has(u)).map(u => [u, d.rate.get(u)])),
      setHits: async m => { for (const [u, l] of m) d.rate.set(u, l); },
      known: async (table, ids) => new Set(ids.filter(id => d[table].has(id))),
      insert: async (table, rows, at) => { for (const r of rows) d[table].set(r.id, { ...r, received_at: at }); },
      addWins: async rows => { for (const r of rows) { const k = [r.deck, r.form, r.rules_version, r.sec_from].join('|'); d.wins.set(k, (d.wins.get(k) || 0) + r.wins); } },
      /* рейтинг */
      decision: async (u, a) => d.decisions.get(u + '|' + a)?.json ?? null,
      setDecision: async (u, a, json, at) => { d.decisions.set(u + '|' + a, { json, at }); },
      attempts: async (x, u) => [...d.attempts.values()].filter(r => r.d === x && r.u === u).map(({ attempt, t0, state, deal, build }) => ({ attempt, t0, state, deal, build })),
      setAttempt: async (r, at) => { const k = [r.d, r.u, r.attempt].join('|'); d.attempts.set(k, { build: '', ...d.attempts.get(k), ...r, at }); },
      day: async (x, u) => { const r = d.days.get(x + '|' + u); return r ? { alias: r.alias, time: r.time, score: r.score } : null; },
      addDay: async (r, at) => { d.days.set(r.d + '|' + r.u, { ...r, at }); add(d.daySlots, r.d + '|' + r.slot, 1); },
      dayLog: async (x, h) => d.dayLogs.get(x + '|' + h)?.u ?? null,
      setDayLog: async (x, h, u, at) => { d.dayLogs.set(x + '|' + h, { u, at }); },
      daySlots: async x => slots(d.daySlots, x),
      dayTop: async (x, n) => { const l = day(x).sort(byRk).slice(0, n); s.reads += l.length; return l.map(({ u, alias, time, score }) => ({ u, alias, time, score })); },
      dayBefore: async (x, lo, rk, hi) => { const l = day(x).filter(r => r.rk >= lo && r.rk < hi); s.reads += l.length; return { ahead: l.filter(r => r.rk < rk).length, le: l.length }; },
      dayTimes: async (x, lo, from, n) => { s.reads += from + n; return day(x).filter(r => r.rk >= lo).sort(byRk).slice(from, from + n).map(r => r.time); },
      level: async (k, u) => { const r = d.levels.get(k + '|' + u); return r ? { time: r.time, score: r.score } : null; },
      setLevel: async (r, at, move) => { d.levels.set(r.k + '|' + r.u, { ...r, at }); if (move.add != null) add(d.levelSlots, r.k + '|' + move.add, 1); if (move.drop != null) add(d.levelSlots, r.k + '|' + move.drop, -1); },
      levelSlots: async k => slots(d.levelSlots, k),
      levelRange: async (k, lo, t) => { const l = lvl(k).filter(r => r.time >= lo && r.time <= t); s.reads += l.length; return l.length; },
      levelTimes: async (k, lo, from, n) => { s.reads += from + n; return lvl(k).map(r => r.time).filter(t => t >= lo).sort((a, b) => a - b).slice(from, from + n); },
    };
  };
  const run = async fn => {
    const d = Object.fromEntries(TABLES.map(t => [t, new Map(s[t])]));
    const out = await fn(api(d));
    if (s.fail) throw s.fail;          /* сбой в момент подтверждения записи */
    Object.assign(s, d);
    return out;
  };
  s.transaction = fn => { const p = queue.then(() => run(fn)); queue = p.catch(() => {}); return p; };
  /* снимок только для чтения: видит подтверждённое, ничего не пишет и очереди записей не ждёт */
  s.read = async fn => { if (s.fail) throw s.fail; return fn(api(s)); };
  /* подложить готовые строки (локальный сервер, тесты): счётчик отрезка растёт вместе со строкой. slot — отрезок времени строки (slotOf) */
  s.seedDay = r => { const k = r.d + '|' + r.u; if (!s.days.has(k)) add(s.daySlots, r.d + '|' + r.slot, 1); s.days.set(k, r); };
  s.seedLevel = r => { const k = r.k + '|' + r.u; if (!s.levels.has(k)) add(s.levelSlots, r.k + '|' + r.slot, 1); s.levels.set(k, r); };
  return s;
}
