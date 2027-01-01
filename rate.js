/* Клиент рейтинга (ТЗ 3.2, §7–8). Страница игры грузит этот файл, только когда задан адрес рейтинга RATE: без адреса файл не запрашивается.
   Файл оставляет одну функцию tilesRate: страница вызывает её после загрузки и передаёт то, чем клиент пользуется (правила P, хранилище LS,
   тексты t и say, экраны и карточки; live() — что открыто сейчас). Функция добавляет тексты и стили таблицы, отправляет победы, случившиеся
   до загрузки (E.wait), и возвращает клиента, которым страница заменяет заглушку RT. FOR — сборка, для которой файл выложен (вписывает выкладка):
   странице другой сборки функция отвечает null, и та остаётся с личными рекордами, пока не обновится сама. */
window.tilesRate = E => {
  'use strict';
  const FOR = '';
  const { RATE, BUILD, P, LS, parse, t, say, trail, utcDay, clockText, scrHead, redrawScreen, drawCard, live } = E;
  if (!RATE || (FOR && FOR !== BUILD)) return null;
  Object.assign(P.TXT.ru, {rateRule: 'В таблицу дня идёт первая победа за день. Время в таблице идёт и на паузе.', rateTip: 'Время в таблице идёт и на паузе.', rateCheck: 'Проверяем результат…', rateOk: 'Результат проверен и сохранён.', rateLate: 'Из-за связи результат не попал в таблицу — остался личный рекорд. Сыграйте заказ ещё раз.', rateClock: 'Часы устройства перевели во время партии: результат не попал в таблицу. Сыграйте заказ ещё раз.', ratePlace: 'Место в таблице дня: {n} из {of}.', rateFirst: 'Место по первой победе дня: {n} из {of}.', rateOwn: 'Только личный рекорд.', rateOff: 'Нет связи: пока только личный рекорд.', rateFast: 'Быстрее {n}% игроков', boardT: 'Таблица дня', boardB: 'Таблица', boardWho: 'Игрок', boardNo: 'Игрок {n}', boardPlace: 'Место', boardN: 'Участников: {n}', boardMed: 'Медиана времени: {a}', boardLoad: 'Загружаем таблицу…', boardNone: 'Таблица пока недоступна.', boardYou: 'вы', hotBoard: 'Доска у двери', sharePlace: 'Моё место сегодня: {n} из {of}.', dataRate: 'Включена таблица дня. После победы на сервер уходят имя игрока из списков игры, случайный номер, время, очки, звёзды и журнал ходов расклада: по нему сервер проверяет результат. Другим игрокам в таблице видны только имя, время и очки. Настоящих имён и адресов почты там нет.', nameSayR: 'Имя составляется из двух слов и числа. Другие игроки видят его в таблице дня.'});
  Object.assign(P.TXT.en, {rateRule: 'Your first win of the day goes to the daily board. Board time keeps running while paused.', rateTip: 'Board time keeps running while paused.', rateCheck: 'Checking the result…', rateOk: 'The result is checked and saved.', rateLate: 'The connection was down: this result missed the board and stays a personal record. Play the order again.', rateClock: 'The device clock changed during the game: this result missed the board. Play the order again.', ratePlace: 'Daily board place: {n} of {of}.', rateFirst: 'Place by your first win today: {n} of {of}.', rateOwn: 'Personal record only.', rateOff: 'No connection: personal record only for now.', rateFast: 'Faster than {n}% of players', boardT: 'Daily board', boardB: 'Board', boardWho: 'Player', boardNo: 'Player {n}', boardPlace: 'Place', boardN: 'Players: {n}', boardMed: 'Median time: {a}', boardLoad: 'Loading the board…', boardNone: 'The board is not available yet.', boardYou: 'you', hotBoard: 'Board by the door', sharePlace: 'My place today: {n} of {of}.', dataRate: 'The daily board is on. After a win the game sends your player name from the game’s word lists, a random number, time, score, stars and the log of moves in the deal: the server checks the result against it. Other players see only the name, time and score on the board. It holds no real names or email addresses.', nameSayR: 'The name is built from two words and a number. Other players see it on the daily board.'});
  Object.assign(P.TXT.pt, {rateRule: 'A primeira vitória do dia entra na tabela do dia. O tempo da tabela corre mesmo na pausa.', rateTip: 'O tempo da tabela corre mesmo na pausa.', rateCheck: 'Conferindo o resultado…', rateOk: 'O resultado foi conferido e salvo.', rateLate: 'A conexão caiu: este resultado não entrou na tabela e ficou como recorde pessoal. Jogue o pedido de novo.', rateClock: 'O relógio do aparelho mudou durante a partida: este resultado não entrou na tabela. Jogue o pedido de novo.', ratePlace: 'Lugar na tabela do dia: {n} de {of}.', rateFirst: 'Lugar pela primeira vitória de hoje: {n} de {of}.', rateOwn: 'Só o recorde pessoal.', rateOff: 'Sem conexão: por agora só o recorde pessoal.', rateFast: 'Mais rápido que {n}% dos jogadores', boardT: 'Tabela do dia', boardB: 'Tabela', boardWho: 'Jogador', boardNo: 'Jogador {n}', boardPlace: 'Lugar', boardN: 'Participantes: {n}', boardMed: 'Tempo mediano: {a}', boardLoad: 'Carregando a tabela…', boardNone: 'A tabela ainda não está disponível.', boardYou: 'você', hotBoard: 'Quadro junto à porta', sharePlace: 'Meu lugar hoje: {n} de {of}.', dataRate: 'A tabela do dia está ligada. Depois da vitória o jogo envia o nome do jogador das listas do jogo, um número aleatório, o tempo, a pontuação, as estrelas e o diário de jogadas da partida: o servidor confere o resultado por ele. Os outros jogadores veem na tabela só o nome, o tempo e a pontuação. Não há nomes reais nem e-mails.', nameSayR: 'O nome é feito de duas palavras e um número. Os outros jogadores o veem na tabela do dia.'});
  document.head.append(Object.assign(document.createElement('style'), { textContent: '.day-t td, .day-t th { padding-left: 8px; } .day-t td:first-child, .day-t th:first-child { padding-left: 0; width: 2.6em; } .rec.day-t td:nth-child(2) { white-space: normal; overflow-wrap: anywhere; } .day-t td:nth-child(n+3) { white-space: nowrap; font-variant-numeric: tabular-nums; } .day-t .mine td { font-weight: 700; } .day-t .apart td { border-top-width: 3px; } .day-t + .dim-t, .day-n { margin: 12px 0; }' }));
  /* Рейтинг: старт заказа дня, результат победы с журналом партии, таблица дня и справочная медиана (docs/server.md, раздел «Рейтинг»).
     Запись tiles-rate: q — очередь неотправленных результатов [{id, d, b}], at — попытка заказа по номеру партии и миг ответа на старт {a, t}, v — ответ сервера по номеру партии
     {s, r, p, t, f}, day — подтверждённое место за дату {d, p, t}, open — дата, на которую таблица открыта. Результат лежит в очереди, пока сервер
     не ответил по существу: без сети он уходит позже, повторы — через 5, 15, 45 секунд и дальше до 10 минут, после 429 и 503 — не раньше срока из ответа (TM-09, SV-05).
     Запросы игру не ждут и не останавливают */
  const blank = () => ({ q: [], at: {}, v: {}, day: null, open: '' }), tail = (o, n) => Object.fromEntries(Object.entries(o).slice(-n));
  const read = () => { const o = parse(LS.get('tiles-rate')), b = blank(); if (!o || typeof o !== 'object' || Array.isArray(o)) return b; return { q: Array.isArray(o.q) ? o.q.filter(x => x && x.id && x.b) : [], at: o.at && typeof o.at === 'object' ? o.at : {}, v: o.v && typeof o.v === 'object' ? o.v : {}, day: o.day && o.day.d ? o.day : null, open: typeof o.open === 'string' ? o.open : '' }; };
  const write = o => LS.set('tiles-rate', JSON.stringify({ ...o, q: o.q.slice(-8), at: tail(o.at, 3), v: tail(o.v, 6) }));
  let going = false, fails = 0, hold = 0, timer = 0, off = false, brd = null, loading = '';
  const call = async (what, body, more = '') => {
    const stop = new AbortController(), wait = setTimeout(() => stop.abort(), 12000);
    try { const r = await fetch(RATE + (RATE.includes('?') ? '&' : '?') + 'do=' + what + more, { signal: stop.signal, credentials: 'omit', ...(body ? { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'text/plain' } } : {}) }); return { status: r.status, after: +r.headers.get('retry-after') || 0, json: await r.json().catch(() => null) }; }
    catch (e) { return { status: 0 }; } finally { clearTimeout(wait); }
  };
  /* ответ пришёл или связь изменилась: карточка победы и открытый экран показывают новое состояние. Карточка победы сначала доигрывает своё появление
     (сцена, звёзды): строка о таблице меняется после него, одним шагом */
  let showT = 0;
  const show = () => { clearTimeout(showT); const { scr, card, cardAt } = live(), wait = card === 'done' ? 1800 - (performance.now() - cardAt) : 0; if (wait > 0) { showT = setTimeout(show, wait); return; } if (card === 'done' || card === 'order') drawCard(false); if (scr === 'home' || scr === 'rank') redrawScreen(); };
  const later = ms => { clearTimeout(timer); timer = setTimeout(flush, ms + 50); };
  const placed = (st, d, j) => { if (d && j.place && j.total) { st.day = { d, p: j.place, t: j.total }; st.open = d; } };
  async function flush() {
    if (!RATE || going || Date.now() < hold) return;
    const item = read().q[0];
    if (!item) return;
    going = true;
    const r = await call('result', item.b), j = r.json;
    going = false;
    /* 400 — сервер такого результата не примет никогда: он остаётся только личным рекордом; сеть, 429 и сбой сервера — повтор позже */
    if (!(r.status === 200 && j && j.ok) && r.status !== 400) { off = !r.status; fails++; const ms = Math.max((r.after || 0) * 1000, Math.min(5000 * 3 ** (fails - 1), 6e5)); hold = Date.now() + ms; show(); return later(ms); }
    fails = 0; off = false; hold = 0;
    const st = read();
    st.q = st.q.filter(x => x.id !== item.id);
    st.v[item.id] = r.status === 400 ? { s: 'rejected' } : { s: j.status, ...(j.reason ? { r: j.reason } : {}), ...(j.place ? { p: j.place, t: j.total } : {}), ...(j.faster != null ? { f: j.faster } : {}) };
    if (r.status === 200) placed(st, item.d, j);
    brd = null;   /* таблица, полученная до этого ответа, устарела: в ней ещё нет своей строки */
    write(st); show();
    if (st.q.length) later(2500);
  }
  /* старт заказа до первого хода: сервер запоминает время. Неотправленный результат заказа ждёт в очереди — новая попытка в зачёт не идёт,
     иначе её старт закрыл бы прежнюю. Ответ, пришедший позже 8 секунд, не берётся: партия останется личным рекордом, а не отказом по часам */
  async function start(c) {
    const u = LS.get('tiles-uid');
    if (!RATE || !u || !c.lg || read().q.some(x => x.d)) return;
    const at = Date.now(), r = await call('start', { u, d: c.date, deal: c.deck, form: 'base', pv: P.pvKey(), rules: P.RULES_V, build: BUILD || 'dev', restart: true }), j = r.json;
    if (r.status !== 200 || !j || !j.ok || !j.attempt || Date.now() - at > 8000) return;
    const st = read(); st.at[c.id] = { a: j.attempt, t: Date.now() }; write(st);
  }
  function push(id, body, d) {
    const st = read();
    if (st.v[id] || st.q.some(x => x.id === id)) return;
    /* заказ без подтверждённого старта (не было сети) в таблицу не идёт: запрос не нужен */
    const at = d ? st.at[id] : null;
    /* wall — время от ответа на старт до победы по часам устройства, вместе с паузами: по нему сервер видит, что результат дошёл с опозданием */
    if (d && !at) st.v[id] = { s: 'personal', r: 'nostart' }; else st.q.push({ id, d, b: { ...body, ...(d ? (at.a ? { attempt: at.a, wall: Math.max(0, Date.now() - at.t) } : { attempt: at }) : {}) } });
    write(st); fails = 0; hold = 0; flush();
  }
  /* строка о результате заказа на карточке победы; '' — про эту партию серверу ничего не отправлялось */
  function line(id) {
    if (!RATE) return '';
    const st = read(), v = st.v[id];
    if (st.q.some(x => x.id === id)) return t(off ? 'rateOff' : 'rateCheck');
    return !v ? '' : v.p ? t(v.s === 'accepted' ? 'ratePlace' : 'rateFirst', { n: v.p, of: v.t }) : t(v.s === 'accepted' ? 'rateOk' : v.r === 'delay' ? 'rateLate' : v.r === 'clock' ? 'rateClock' : 'rateOwn');
  }
  const faster = id => { const v = RATE ? read().v[id] : null; return v && v.f != null ? v.f : null; };
  const isOpen = (d = utcDay()) => !!RATE && read().open === d;
  const place = (d = utcDay()) => { const q = RATE ? read().day : null; return q && q.d === d ? q : null; };
  /* таблица дня: ответ держится минуту; full — вместе со справочной медианой (ST-06). Возвращает то, что уже есть: null — ещё грузится */
  function board(full) {
    const d = utcDay(), u = LS.get('tiles-uid');
    if (!RATE || !u) return null;
    const have = brd && brd.d === d ? brd : null;
    if ((!have || Date.now() - have.at > 6e4 || (full && have.med === undefined)) && loading !== d) {
      loading = d;
      (async () => {
        const more = '&d=' + d + '&u=' + encodeURIComponent(u), r = await call('board', null, more), ok = r.status === 200 && r.json && r.json.ok, m = ok && r.json.open && full ? await call('norm', null, '&mode=daily' + more) : null;
        loading = '';
        if (!ok && have) return;
        const st = read(), was = st.open === d;
        brd = { d, at: Date.now(), data: ok ? r.json : false, ...(full ? { med: (m && m.json && m.json.median) || 0 } : {}) };
        if (ok) { const me = r.json.open ? r.json.me || r.json.top.find(q => q.me) : null; if (r.json.open) st.open = d; else if (was) st.open = ''; if (me) st.day = { d, p: me.place, t: r.json.total }; write(st); }
        const { scr } = live();
        if (scr === 'rank' || (scr === 'home' && was !== (st.open === d))) redrawScreen();
      })();
    }
    return have;
  }
  addEventListener('online', () => { hold = 0; flush(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) flush(); });
  setTimeout(flush, 1500);
  function rank() {
    const b = board(true), q = b && b.data, sec = ms => clockText(Math.round(ms / 1000)), me = q && q.open && q.me && !q.top.some(r => r.me) ? { ...q.me, me: 2 } : null;
    const row = r => `<tr${r.me ? ` class="mine${r.me > 1 ? ' apart' : ''}"` : ''}><td>${r.place}</td><td>${r.alias ? P.nameText(r.alias, E.LANG) : t('boardNo', { n: r.no })}${r.me ? ` <span class="dim-t">(${t('boardYou')})</span>` : ''}</td><td>${sec(r.time)}</td><td>${say('num', { n: r.score })}</td></tr>`;
    return scrHead(t('boardT')) + `<div class="scr-in">${!b ? `<p class="dim-t" role="status">${t('boardLoad')}</p>` : !q || !q.open ? `<p class="dim-t" role="status">${t('boardNone')}</p>` : `<p class="day-n">${t('boardN', { n: q.total })}</p><table class="rec day-t"><thead><tr><th>${t('boardPlace')}</th><th>${t('boardWho')}</th><th>${t('timeT')}</th><th>${t('total')}</th></tr></thead><tbody>${q.top.map(row).join('')}${me ? row(me) : ''}</tbody></table>${b.med ? `<p class="dim-t">${t('boardMed', { a: sec(b.med) })}</p>` : ''}`}<button class="wide-b" data-scr="close">${t(trail.length ? 'back' : 'toGame')}</button></div>`;
  }
  /* победа уходит на проверку: обычная (не лёгкая) победа в кампании и заказ дня; партия без журнала, по прежним правилам или с уцелевшим одним полем — нет.
     c, g, m, n — партия, поле, режим и номер на миг победы */
  function won(sc, c, g, m, n) {
    const u = LS.get('tiles-uid'), day = m === 'day', hid = c.hr && c.hr.id;
    if (!u || !c.lg || c.easy || c.cut || c.bn || m === 'train' || (day && !c.ov) || P.rulesOf(c) !== P.RULES_V) return;
    let root = g; while (root.prev) root = root.prev;
    push(c.id, { u, mode: day ? 'daily' : 'level', pv: P.pvKey(), rules: P.RULES_V, deal: c.multi ? c.multi.list.map(q => q.deck).join('+') : c.deck, form: c.multi ? c.multi.list[0].form : root.form,
      time: Math.round(c.ms || 0), score: sc.total, stars: sc.stars, log: c.lg, alias: P.nameOf(live().prog, u), build: BUILD || 'dev', ...(hid === 'class' || hid === 'ret2' ? { help: hid } : {}), ...(day ? { d: c.date } : { n, map: P.verOf(c.deck), attempt: c.id }) }, day ? c.date : '');
  }
  /* победы, случившиеся до загрузки файла, уходят на проверку теперь; открытые экран и карточка получают строки и кнопки рейтинга, когда страница уже заменила заглушку */
  for (const a of E.wait) won(...a);
  Promise.resolve().then(() => { const { scr, card } = live(); if (['home', 'rank', 'data', 'name'].includes(scr)) redrawScreen(); if (card === 'done' || card === 'order') drawCard(false); });
  return { on: true, start, won, line, faster, isOpen, place, board, rank, read, set: v => { brd = v; } };
};
