/* Перебор нарисованной рамки игры по сетке окон. Копия mockups/frame-sweep.js для самой игры:
   экран строит window.__tiles.paintAt, форму выбирает PURE.fit, прямоугольник поля возвращает paintAt.
   tests/layout.test.mjs проверяет прямоугольники расчёта; этот перебор проверяет то, что по ним нарисовано:
   настоящие кнопки, подписи, бейджи и места полки, измеренные в браузере на настоящем шрифте.

   Прогонять на каждом шрифте, который может достаться игроку (?font=georgia ставит первой широкую запасную гарнитуру),
   и на обоих языках (?lang=en).

   Запуск: открыть игру (npm run dev), вставить этот файл в консоль и выполнить `await sweepFrames()`.
   Шаг сетки по умолчанию 24: около 6000 окон на одну форму.
   opts.forms — какие формы расклада перебирать: 'auto' (как выбирает игра в начале расклада), 'base', 'tall'.
   opts.phones — какие устройства: true телефон, false компьютер.
   opts.small — перебирать окна МЕНЬШЕ поддерживаемых (от 120×120 до 700×520). Игра рисует их уменьшенным экраном,
   поэтому размеры целей и шрифта там не проверяются, а остальное должно выполняться: ничего не уходит за край,
   не заходит на поле и не накладывается.

   opts.scenes — что стоит в рамке: 'plain' обычный расклад, 'day' строка дня с двумя кнопками, 'got' узор получен, 'gift' первый узор,
   'exit' расклад дня с выходом, 'train' пример, 'tips' подсказки по очереди. По умолчанию 'plain'.
   `await sweepCards()` перебирает карточки: правила по страницам, настройки, победу, остановку, тупик, панно.

   Что считается нарушением:
   - элемент рамки ближе 4 к краю экрана или за ним;
   - элемент рамки заходит на поле;
   - два элемента рамки накладываются (с бейджами и подписями);
   - бейдж кнопки накладывается на её подпись, подпись ближе 4 к краю своей кнопки;
   - цель меньше 44 на 44, текст мельче 14;
   - подсказка заходит на поле, полку, «Отмену» или название расклада, её текст ближе 4 к краю;
   - плитка общей формы и формы, выбранной игрой, меньше 40. Высокая форма, взятая принудительно ('tall'), бывает мельче:
     так выглядит поворот телефона посреди расклада, плитка там 28–35 и нарушением не считается. */
window.sweepFrames = async function (step = 24, extra = [], opts = {}) {
  const T = window.__tiles, forms = opts.forms || ['auto'], phones = opts.phones || [true, false], small = !!opts.small;
  /* в уменьшенном экране отступы уменьшены вместе с ним: порог — ноль, с запасом на дробный масштаб */
  /* opts.lim — остатки помощи с запасом (проверки 4А и 4В): у кнопок помощи появляются числа */
  if (T.lim) T.lim(opts.lim || null);
  const edgeMin = small ? -.01 : 4, lapMin = small ? -.01 : 0;
  const fails = [], count = { all: 0, portrait: 0, labels: 0, icons: 0 };
  const worst = { edge: [1e9, ''], board: [1e9, ''], between: [1e9, ''], badgeText: [1e9, ''], labelInside: [1e9, ''], target: [1e9, ''], font: [1e9, ''], tile: [1e9, ''], bottom: [1e9, ''], bottomSlim: [1e9, ''], rows: [1e9, ''] };
  const low = (key, v, at) => { if (v < worst[key][0]) worst[key] = [Math.round(v * 10) / 10, at]; };
  const name = e => e.dataset.act || (e.querySelector && e.querySelector('title') && e.querySelector('title').textContent) || (e.textContent || e.getAttribute('class') || '').trim().slice(0, 14);
  const gapOf = (a, b) => Math.max(a.x - b.r, b.x - a.r, a.y - b.b, b.y - a.b);

  const L = document.documentElement.lang, S = (k, v) => PURE.say(L, k, v), X = PURE.TXT[L], day = (l1, l2, o) => ({ day: { m: 23, l1, l2, ratio: S('ratio', { n: 7 }), aria: l1, act: 'panno', ...o } });
  const tips = [X.first, X.top, X.side, X.other, X.shelfAny, X.shelf2, ...(X.adSkip ? [X.adSkip, X.adFree] : []), X.put, X.put + ' ' + X.putDay, X.noStore, X.saveErr, X.saveNo, X.otherTab, X.dayNoDeal, S('shelf', { a: 14, at: 'bl', b: 14 }), S('path', { text: S('hintShelf', { a: 14, at: 'bl' }) }), S('maybe', { text: S('shelf', { a: 14, at: 'bl', b: 14 }) }), S('hintPair', { a: 14 }), S('take', { a: 14 }), S('back', { a: 14 }), S('cover', { a: 14 }), S('opened', { list: [14, 12, 15] }),
    X.selfPick, X.twoQ, X.twoYes, X.twoNo, X.migHold, S('serMore', { f: 5 }), S('serMore', { f: 1 }), S('serGoal', { n: 3 }), S('serDone', { n: 3 })];
  const SCENES = {
    plain: () => ({ day: null }), day: () => day(S('dayTile', { a: 23 }), S('have', { n: 6 }), { act: 'day', two: true, wait: true }), got: () => day(X.gotToday, X.full), gift: () => day(S('giftTile', { a: 17 }), X.giftLine, { wait: true }),
    exit: () => ({ day: null, exit: { long: S('toDeal', { n: 128 }), short: X.dealShort.replace('{n}', 128) }, long: S('name', { a: 23 }), short: S('name', { a: 23 }) }),
    train: () => ({ day: null, exit: { long: X.toGame, short: X.dealShort.replace('{n}', 128) }, long: X.sample, short: X.sample }), tips: () => ({ ...day(S('dayTile', { a: 23 }), S('have', { n: 6 }), { act: 'day', two: true }), ...[{}, { most: 2 }, { most: 1, cap: 1 }][turn % 3] }),
    /* версия 3: самая длинная вторая строка шапки, время на экране, расклад из трёх полей; полка на два места без третьего и на одно */
    stat: () => day(S('dayTile', { a: 23 }), S('have', { n: 6 }), { act: 'day', two: true, wait: true, mock: [54, 2880, 5, 12, 2880], stat: true, clock: true, hard: true, most: 2, long: '№128 · 2 ' + (L === 'ru' ? 'из' : 'of') + ' 3', short: '№128 · 2/3' }),
    again: () => ({ day: null, mock: [48, 960, 3, 11, 1960], stat: true, clock: true, hard: true, most: 1, exit: { long: S('toDeal', { n: 128 }), short: X.dealShort.replace('{n}', 128) }, long: X.againT + ' · №128 · 2/3', short: X.againT + ' №128 · 2/3' }),
  };
  let scene = 'plain', turn = 0;

  function one(W, H, phone, sel) {
    if (T.supported(W, H, phone) === small) return;
    const form = sel === 'auto' ? PURE.fit(W, H, PURE.BOXES, phone).shape : sel;
    const at = `${W}×${H} ${phone ? 'телефон' : 'компьютер'}${sel === 'auto' ? '' : ' ' + sel}`, tip = scene === 'tips' ? tips[turn++ % tips.length] : '';
    T.lab(SCENES[scene](), tip);
    const out = T.paintAt(W, H, phone, form), F = out.view, svg = out.svg, o = svg.getBoundingClientRect();
    const R = e => { const r = e.getBoundingClientRect(); return { x: r.left - o.left, y: r.top - o.top, r: r.right - o.left, b: r.bottom - o.top }; };
    const board = { x: out.board.x, y: out.board.y, r: out.board.x + out.board.w, b: out.board.y + out.board.h };
    count.all++; count[F.frame === 'portrait' ? 'portrait' : F.labels ? 'labels' : 'icons']++;
    if (sel !== 'tall' && !small) { low('tile', F.T, at); if (F.T < 40) fails.push(`${at}: плитка ${F.T}`); }

    const items = [...svg.querySelectorAll('g.btn, rect.slot, text')].filter(e => !e.closest('.tile, .tip') && !(tip && e.closest('.day')) && !(e.tagName !== 'g' && e.closest('g.btn'))).map(e => ({ e, n: name(e), r: R(e) }));
    for (const it of items) {
      const m = Math.min(it.r.x, it.r.y, W - it.r.r, H - it.r.b);
      low('edge', m, `${at}: ${it.n}`);
      if (m < edgeMin) fails.push(`${at}: «${it.n}» у края, отступ ${Math.round(m * 10) / 10}`);
      const g = gapOf(it.r, board);
      low('board', g, `${at}: ${it.n}`);
      if (g < lapMin) fails.push(`${at}: «${it.n}» на поле, заход ${Math.round(-g * 10) / 10}`);
    }
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const g = gapOf(items[i].r, items[j].r);
      low('between', g, `${at}: ${items[i].n} и ${items[j].n}`);
      /* у двух строк подряд рамки букв перекрываются на высоту выносных элементов: это не наложение */
      if (g < lapMin - (items[i].e.tagName === 'text' && items[j].e.tagName === 'text' ? .27 * parseFloat(items[i].e.getAttribute('font-size')) : 0)) fails.push(`${at}: «${items[i].n}» и «${items[j].n}» накладываются на ${Math.round(-g * 10) / 10}`);
    }
    for (const it of items) {
      if (it.e.tagName !== 'g' && !it.e.matches('rect.slot')) continue;
      const face = it.e.matches('rect.slot') ? it.e : it.e.querySelector('.b-face, .slot, .hit');
      if (face) { const f = R(face), s = Math.min(f.r - f.x, f.b - f.y); low('target', s, `${at}: ${it.n}`); if (!small && s < 43.9) fails.push(`${at}: цель «${it.n}» ${Math.round(s)}`); }
      const bdg = it.e.tagName === 'g' && it.e.querySelector('circle.bdg'), tx = it.e.tagName === 'g' && it.e.querySelector('text.b-tx');
      if (face && tx) { const f = R(face), q = R(tx), m = f.r - q.r; low('labelInside', m, `${at}: ${it.n}`); if (m < edgeMin) fails.push(`${at}: подпись «${it.n}» у края кнопки, запас ${Math.round(m * 10) / 10}`); }
      if (bdg && tx) {
        const c = R(bdg), t = R(tx), cx = (c.x + c.r) / 2, cy = (c.y + c.b) / 2, rad = (c.r - c.x) / 2;
        const dx = Math.max(t.x - cx, 0, cx - t.r), dy = Math.max(t.y - cy, 0, cy - t.b), d = Math.hypot(dx, dy) - rad;
        low('badgeText', d, `${at}: ${it.n}`);
        if (d < lapMin) fails.push(`${at}: бейдж на подписи «${it.n}», заход ${Math.round(-d * 10) / 10}`);
      }
    }
    /* строка дня: каждая строчка внутри своей кнопки и не на плитке */
    if (!tip) for (const b of svg.querySelectorAll('.day g.btn')) { const f = R(b.querySelector('.b-face')), g = b.querySelector('.tile'), q = g && R(g); for (const x of b.querySelectorAll('text')) { const r = R(x), m = Math.min(f.r - r.r, r.y - f.y + 2, f.b - r.b + 2, q ? r.x - q.r : 9); if (m < 0) fails.push(`${at}: строка дня «${x.textContent.slice(0, 12)}» не помещается, ${Math.round(m * 10) / 10}`); } }
    if (svg.querySelector('g.stat') && /^\d+$/.test(svg.querySelector('g.stat .left').textContent)) bare.add(at);
    if (tip) {
      const box = R(svg.querySelector('.tip rect')), m = Math.min(box.x, box.y, W - box.r, H - box.b), edge = small ? 0 : 4;
      if (m < edge - .1) fails.push(`${at}: подсказка у края ${Math.round(m)}`);
      if (gapOf(box, board) < lapMin) fails.push(`${at}: подсказка на поле, заход ${Math.round(-gapOf(box, board))}`);
      for (const e of svg.querySelectorAll('rect.slot, g.btn[data-act="undo"]')) if (!e.closest('.tile') && gapOf(box, R(e)) < lapMin) fails.push(`${at}: подсказка закрывает ${name(e)}`);
      for (const e of svg.querySelectorAll('.head')) if (gapOf(box, R(e)) < lapMin) fails.push(`${at}: подсказка закрывает название`);
      for (const e of svg.querySelectorAll('.tip text')) { const r = R(e), q = Math.min(r.x - box.x, box.r - r.r, r.y - box.y + 3, box.b - r.b + 3); low('labelInside', q, at + ': подсказка'); if (q < (small ? 0 : 3)) fails.push(`${at}: текст подсказки «${e.textContent.slice(0, 14)}» у края, ${Math.round(q * 10) / 10}`); }
      if (svg.querySelectorAll('.tip text').length && tip.split(' ').length > svg.querySelector('.tip').textContent.split(' ').length + svg.querySelectorAll('.tip text').length) cut++;
    }
    for (const t of svg.querySelectorAll('text')) { const fs = parseFloat(t.getAttribute('font-size')); low('font', fs, `${at}: ${t.textContent.slice(0, 12)}`); if (fs < 14) fails.push(`${at}: текст ${fs}`); }
    if (board.x < lapMin || board.y < lapMin || board.r > W - lapMin || board.b > H - lapMin) fails.push(`${at}: поле за экраном`);
    /* низ вертикальной рамки не прилипает к краю окна (над панелью браузера телефона): под нижней кнопкой помощи не меньше 8,
       в компактной рамке — 12; между рядом полки и рядом кнопок помощи не меньше 6 */
    if (F.frame === 'portrait' && !small) {
      const help = [...svg.querySelectorAll('g.btn[data-act="undo"], g.btn[data-act="hint"], g.btn[data-act="shuffle"]')].map(R), slots = [...svg.querySelectorAll('rect.slot')].filter(e => !e.closest('.tile, .tip, g.btn')).map(R);
      if (help.length) {
        const m = H - Math.max(...help.map(r => r.b)), need = F.labels ? 8 : 12; low(F.labels ? 'bottom' : 'bottomSlim', m, at);
        if (m < need - .01) fails.push(`${at}: под кнопками помощи до края ${Math.round(m * 10) / 10}, нужно ${need}`);
        if (slots.length) { const g = Math.min(...help.map(r => r.y)) - Math.max(...slots.map(r => r.b)); low('rows', g, at); if (g < 6 - .01) fails.push(`${at}: между полкой и кнопками помощи ${Math.round(g * 10) / 10}, нужно 6`); }
      }
    }
  }

  let n = 0, cut = 0; const bare = new Set();
  for (scene of opts.scenes || ['plain']) for (const sel of forms) for (const phone of phones) {
    const x = small ? [120, 700, 120, 520] : [320, 2000, 282, 1300];
    for (let W = x[0]; W <= x[1]; W += step) for (let H = x[2]; H <= x[3]; H += step) { one(W, H, phone, sel); if (++n % 200 === 0) await new Promise(r => setTimeout(r)); }
    for (const [W, H] of extra) one(W, H, phone, sel);
  }
  /* сводка: нарушения одного рода вместе, с первым примером */
  const kinds = {};
  for (const f of new Set(fails)) { const k = f.replace(/^\S+ \S+( base| tall)?: /, '').replace(/[\d.]+/g, 'N'); (kinds[k] = kinds[k] || { n: 0, first: f }).n++; }
  T.lab();
  return (window.sweepResult = { cut, bare: bare.size, bareAt: [...bare].slice(0, 6), count, fails: new Set(fails).size, kinds, worst });
};

/* Карточки: окна от наименьшего поддерживаемого, каждая карточка в самом полном виде */
window.sweepCards = async function (step = 48) {
  const T = window.__tiles, L = document.documentElement.lang, S = (k, v) => PURE.say(L, k, v), X = PURE.TXT[L], A = (...k) => k.map(q => ({ label: X[q] || q, act: q })), two = s => s.replace(/([.?!]) /g, '$1\n');
  const text = s => ({ k: 'text', s }), O = PURE.ORDER, note = { k: 'note', s: X.pannoNote }, lost = { k: 'note', s: X.noStore }, seal = { k: 'seal', s: X.clean }, week = { k: 'week', list: PURE.week(PURE.newPanno(), '2026-12-22') };
  /* версия 3: карточка победы со всеми строками и наградами сразу, с рекордом, со следующим трудным; расклад дня; первый узор на №1 */
  const sc = { pairs: 72, base: 720, ser: 31, series: 310, hint: 144, shelf: 144, mix: 72, pace: 144, sec: 325, norm: 432, k: 2, total: 3068, stars: 2, toNext: 12 }, res = o => ({ m: null, n: 7, id: 1, fresh: true, ...o, v3: { sc, up: true, quick: true, had: true, was: 2988, wasT: 400, best: { p: 3068, t: 325 }, marks: [], rank: null, seal: false, ...o.v3 } });
  const v3 = { win: T.spec('done', res({ v3: {} })), winBest: T.spec('done', res({ v3: { up: false, quick: false, rank: 5 } })), winAll: T.spec('done', res({ v3: { seal: true, rank: 5, marks: ['three', 'fast'] } })), winMark: T.spec('done', res({ v3: { seal: true, marks: ['chapStars'] } })) };
  /* карточка победы с мастерской (UI-08): шаг мастерской и цель; примерка занавесок после №5; финал главы с анонсом и наградами */
  if (T.specB) { const b = (o, n) => T.specB(res({ v3: { first: true, ...o } }), n); Object.assign(v3, { winB: b({ step: 'lamp' }, 3), winBCurt: b({ step: 'walls', marks: ['three', 'fast', 'clean'] }, 5), winBFin: b({ fin: 0, seal: true, marks: ['chapStars', 'three'] }, 10) }); }
  /* заказ дня: карточка до старта, по старой ссылке, с готовой рамой и примеркой, подтверждение замены, победа с участком и победа с третьим участком и наградами */
  if (T.specOrd) { const D = k => new Date(Date.now() - 864e5 * k).toJSON().slice(0, 10), O1 = { v: 1, best: { [D(0)]: 3068 }, n: 1, parts: { frame: [D(0)] }, pick: {} }, O3 = { v: 1, best: { [D(0)]: 3068, [D(1)]: 1, [D(2)]: 1 }, n: 3, parts: { frame: [D(2), D(1), D(0)] }, pick: {} };
    Object.assign(v3, { order: T.specOrd('order'), orderLink: T.specOrd('order', { orders: O1, link: '2026-01-05' }), orderPick: T.specOrd('order', { orders: O3 }), orderSwap: T.specOrd('orderSwap'),
      orderWin: T.specOrd('done', { orders: O1 }, res({ v3: { ord: { part: 1 }, marks: ['three', 'fast'] } })), orderWinPick: T.specOrd('done', { orders: O3 }, res({ v3: { ord: { part: 3, done: true }, seal: true, marks: ['panno', 'three', 'fast'] } })),
      /* ещё один расклад (5А): предложение на победе заказа, начатый бонус на карточке заказа, его карточка победы */
      orderWinBonus: T.specOrd('done', { orders: O1, bonus: 'go' }, res({ v3: { ord: { part: 1 }, marks: ['three', 'fast'] } })), orderBonus: T.specOrd('order', { orders: O1, bonus: 'cont' }), bonusWin: T.specOrd('done', { bn: 1 }, res({ v3: {} })) }); }
  v3.winHard = { ...v3.winAll, blocks: [...v3.winAll.blocks, { k: 'note', opt: 1, s: X.hardNext }] };
  /* идеальный расклад (S10a): строка под звёздами вместе с достижением и цель «для идеального расклада» на победе с тремя звёздами */
  Object.assign(v3, { winPf: T.spec('done', res({ v3: { pf: 1, seal: true, marks: ['ideal', 'three', 'fast'] } })), winPf10: T.spec('done', res({ v3: { pf: 1, marks: ['ideal10'] } })), winPfGoal: T.spec('done', res({ v3: { pfm: 'shelf', marks: ['three'] } })), winPfSlot: T.spec('done', res({ v3: { pfm: 'slot' } })) });
  if (T.specB) v3.winBPf = T.specB(res({ v3: { first: true, step: 'lamp', pf: 1, marks: ['ideal', 'three'] } }), 3);
  /* заголовок карточки не пересекает кнопки: победа с настоящими подзаголовками кампании («№ · силуэт · глава») — самым длинным и самым длинным из тех,
     что на узкой карточке ещё стоят одной строкой (до 30 знаков). Такая строка дотягивается до значка «Домой» в углу; правило о наложении ниже ловит касание */
  { const subs = [];
    for (let n = 3; n <= PURE.LAST; n++) { const v = PURE.mapLevel(n).variants[0], q = v.list && v.list.length === 1 ? PURE.SILHOUETTES[v.list[0][0]] : null;
      subs.push([X.dealShort.replace('{n}', n), q ? (L === 'ru' ? q.name : q.en) : S('fields', { n: v.list ? v.list.length : 2 }), PURE.chapterName(PURE.chapterOf(n), L)].join(' · ')); }
    subs.sort((a, b) => b.length - a.length);
    const sub = str => ({ ...v3.win, blocks: v3.win.blocks.map((b, i) => (i === 0 && b && b.k === 'text' ? { ...b, s: str } : b)) });
    v3.winLong = sub(subs[0]); v3.winLong1 = sub(subs.find(q => q.length <= 30) || subs[subs.length - 1]); }
  /* площадка: помощь за видео — третье место, перемешивание, подсказка; остановка и тупик с подписью о ролике; «Ещё 12 пар за видео» на победе заказа */
  if (X.adNote) { const ad = { k: 'note', s: X.adNote };
    Object.assign(v3, { moreAd: { title: X.more, blocks: [text(X.how5a), ad], acts: A('moreAd', 'notNow') }, mixAd: { title: X.shuffle, blocks: [text(X.shuffleAdWhy), ad], acts: A('shuffleAd', 'notNow') },
      hintAd: { title: X.hint, blocks: [text(X.hintAdWhy), ad], acts: A('hintAd', 'notNow') }, stuckAd: { title: X.stuck, blocks: [text(X.stuckWhy), ad], acts: A('stuckUndo', 'moreAd', 'shuffleAd') },
      deadAd: { blocks: [{ k: 'big', s: two(X.deadMore) }, ad], acts: A('moreAd', 'goOn') }, endAd: { blocks: [{ k: 'big', s: two(X.deadEnd) }, ad], acts: A('shuffleAd', 'restart', 'goOn') } });
    /* с рейтингом не сочетается: в сборках площадок рейтинга нет (rate.js туда не попадает) */
    if (v3.orderWinBonus && !v3.orderWinBonus.acts.some(a => a.act === 'rank')) { const q = v3.orderWinBonus, i = q.blocks.findIndex(b => b && b.k === 'big');
      v3.orderWinBonusAd = { ...q, blocks: [...q.blocks.slice(0, i + 1), { k: 'note', s: X.bonusAd }, ...q.blocks.slice(i + 1)], acts: q.acts.map(a => (a.act === 'bonus' ? { ...a, label: X.bonusVideo } : a)) }; } }
  const kinds = {
    rules: 'rules', settings: 'settings', menu: 'menu', ...v3,
    done: { top: [3, 0, 16], title: X.done, blocks: [text(X.deal.replace('{n}', 128).replace('{name}', 'Крепость') + '\n' + X.shelfWin), lost], acts: A('next') },
    first: { top: [17], title: X.done, blocks: [text('№128'), { k: 'panno', got: [17], fresh: 17 }, text(S('firstAward', { b: 18 })), seal, lost], acts: A('next', 'seePanno') },
    day: { top: [23], title: S('dayWin', { a: 23, n: 7 }), blocks: [{ k: 'panno', got: O, fresh: 23 }, text(X.full + '.'), seal, lost], acts: [{ label: S('toDeal', { n: 128 }), act: 'exit' }, ...A('seePanno')] },
    panno: { title: X.panno, blocks: [text(S('have', { n: 7 })), { k: 'panno', got: O }, text(X.full + '.'), week, note], acts: A('openDay', 'toGame', 'edgeOff') },
    gap: { title: X.panno, blocks: [text(S('have', { n: 3 })), { k: 'panno', got: O.slice(0, 3) }, text(S('gap', { a: 22, b: 23 })), note], acts: A('contDay', 'toGame') },
    stuck: { title: X.stuck, blocks: [text(X.stuckWhy)], acts: A('stuckUndo', 'moreDo', 'shuffle') },
    dead: { blocks: [{ k: 'big', s: two(X.dead.replace('{n}', 12).replace('{moves}', L === 'ru' ? 'ходов' : 'moves')) }], acts: A('back', 'goOn') },
    end: { blocks: [{ k: 'big', s: two(X.deadEnd) }], acts: A('shuffle', 'restart', 'goOn') },
    more: { title: X.more, blocks: [text(X.how5)], acts: A('moreDo', 'notNow') }, mix: { title: X.shuffle, blocks: [text(X.how6)], acts: A('shuffle', 'notNow') },
    bad: { blocks: [{ k: 'big', s: two(X.bad) }], acts: [...A('retry', 'fresh'), { label: S('toDeal', { n: 128 }), act: 'exit' }] },
    /* проверки 4А и 4В: тупик с ценой возврата и без возвратов, проигрыш, проигрыш с выбором лёгкой попытки */
    ...(X.lostT ? { stuckLim: { title: X.stuck, blocks: [text(X.stuckWhy), text(X.retCost.replace('{m}', 1))], acts: A('stuckUndo', 'shuffle', 'restart') },
      deadLim: { blocks: [{ k: 'big', s: two(X.dead.replace('{n}', 12).replace('{moves}', L === 'ru' ? 'ходов' : 'moves')) }, text(X.retCost.replace('{m}', 0))], acts: A('back', 'goOn') },
      deadNo: { blocks: [{ k: 'big', s: two(X.deadNo) }, text(X.retNone)], acts: A('restart', 'goOn') },
      lost: { title: X.lostT, blocks: [text(X.lostDead)], acts: A('lostAgain', 'home') },
      lostEasy: { title: X.lostT, blocks: [text(X.lostStuck), text(X.easyWhy)], acts: A('lostUsual', 'easyGo', 'home') } } : {}),
  };
  const fails = new Set(), gapOf = (a, b) => Math.max(a.x - b.r, b.x - a.r, a.y - b.b, b.y - a.b); let count = 0;
  const one = (W, H, kind) => { let how = 0; for (let page = 0; page < 8; page++) {
    const { svg, page: at0 } = T.sheetAt(W, H, kinds[kind], page); if (at0 < page) break;
    count++;
    const o = svg.getBoundingClientRect(), R = e => { const r = e.getBoundingClientRect(); return { x: r.left - o.left, y: r.top - o.top, r: r.right - o.left, b: r.bottom - o.top }; }, at = `${W}×${H} ${kind}${page ? ' стр. ' + (page + 1) : ''}`, bad = q => fails.add(at + ': ' + q);
    for (const w of svg.querySelectorAll('svg.ws')) { const r = R(w); if (Math.min(r.r - r.x, r.b - r.y) < 95.5) bad(`сцена мастерской ${Math.round(Math.min(r.r - r.x, r.b - r.y))}`); }
    const box = R(svg.querySelector('.card')), m = Math.min(box.x, box.y, W - box.r, H - box.b); if (m < 6) bad(`карточка у края ${Math.round(m)}`);
    const items = [...svg.querySelectorAll('g.btn, text, .tile, rect.slot, rect.card-well')].filter(e => !e.parentNode.closest('.btn, .tile')).map(e => ({ e, n: (e.textContent || e.getAttribute('class')).trim().slice(0, 16), r: R(e.matches('.tile') ? e.querySelector('.t-face') || e : e) }));
    for (const it of items) {
      const top = it.e.matches('.tile') && it.r.y < box.y, q = Math.min(it.r.x - box.x, box.r - it.r.r, box.b - it.r.b, top ? 99 : it.r.y - box.y);
      if (q < (it.e.tagName === 'text' ? 4 : 6)) bad(`«${it.n}» у края карточки ${Math.round(q)}`); if (it.r.y < 2) bad(`«${it.n}» за верхним краем окна`);
      if (it.e.matches('g.btn')) { const f = R(it.e.querySelector('.b-face')); if (Math.min(f.r - f.x, f.b - f.y) < 43.9) bad(`цель «${it.n}» ${Math.round(Math.min(f.r - f.x, f.b - f.y))}`); for (const x of it.e.querySelectorAll('text')) { const r = R(x), q2 = Math.min(r.x - f.x, f.r - r.r); if (q2 < 5) bad(`подпись «${it.n}» у края кнопки ${Math.round(q2)}`); } }
    }
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j]; if ([a, b].some(q => q.e.matches('.card-well')) || (a.e.matches('.tile, .slot') && b.e.matches('.tile, .slot'))) continue;
      const g = gapOf(a.r, b.r), both = a.e.tagName === 'text' && b.e.tagName === 'text'; if (g < (both ? -5 : 0)) bad(`«${a.n}» и «${b.n}» накладываются ${Math.round(-g)}`);
    }
    for (const x of svg.querySelectorAll('text')) if (parseFloat(x.getAttribute('font-size')) < 14) bad('текст ' + x.getAttribute('font-size'));
    /* образцы «семья — торец» в «Как играть» (рисунки версии 4): все шесть на одной странице, плитка вместе с толстым торцом целиком в карточке,
       лицо не уже 18 (торец тогда от 5 px) и не под текстом или кнопкой */
    const es = [...svg.querySelectorAll('.how-e')]; how += es.length; if (es.length && es.length !== 6) bad(`образцов торца ${es.length}`);
    for (const e of es) { const f = R(e.querySelector('.t-face')), d = R(e.querySelector('.t-side')), r = { x: f.x, y: f.y, r: Math.max(f.r, d.r), b: Math.max(f.b, d.b) }, q = Math.min(r.x - box.x, box.r - r.r, box.b - r.b, r.y - box.y);
      if (q < 6) bad(`образец торца у края карточки ${Math.round(q)}`); if (f.r - f.x < 17.9) bad(`образец торца шириной ${Math.round(f.r - f.x)}`);
      for (const it of items) if (!it.e.matches('.tile') && gapOf(r, it.r) < 0) bad(`образец торца под «${it.n}»`); }
    if (kind !== 'rules') break;
  } if (kind === 'rules' && document.documentElement.classList.contains('a4') && how !== 6) fails.add(`${W}×${H} rules: образцов торца на всех страницах ${how}`); };
  let n = 0;
  for (const kind of Object.keys(kinds)) for (let W = 320; W <= 1300; W += step) for (let H = 282; H <= 1000; H += step) { if (T.supported(W, H, true) || T.supported(W, H, false)) one(W, H, kind); if (++n % 100 === 0) await new Promise(r => setTimeout(r)); }
  for (const kind of Object.keys(kinds)) for (const [W, H] of [[320, 484], [320, 568], [568, 282], [375, 667], [390, 844], [1280, 720]]) one(W, H, kind);
  const kindsOf = {}; for (const f of fails) { const k = f.replace(/^\S+ /, '').replace(/[\d.]+/g, 'N'); (kindsOf[k] = kindsOf[k] || { n: 0, first: f }).n++; }
  return { count, fails: fails.size, kinds: kindsOf };
};
