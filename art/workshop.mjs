/* Сцена мастерской (ТЗ 3.2, WS-01, WS-08…WS-10). Иллюстрации — спрайты ws/*.webp, их места — из ws/layout.json (art/build-ws.py).
   Блок между метками <ws> переносится в index.html как есть: он ни к чему снаружи не обращается.
   Комната — три стены 768×768 с одним фоном: 0 «Мастерская» (печь, стол, панно главы 1), 1 «У двери» (дверь, звание, доска, второе окно), 2 «Горница» (панно глав 2–4).
   Слои (имена стабильные): ws-base, ws-room, ws-border, дальше по стене: 0 — ws-panno, ws-shelf, ws-window, ws-sill, ws-stove, ws-floor, ws-table, ws-lamp;
   1 — ws-win2, ws-wall, ws-plaque, ws-door, ws-floor; 2 — ws-pannos, ws-wall, ws-floor; последним ws-light. */
/*<ws>*/
const WS = (() => {
  const S = 768, FLOOR = 524, WALLS = ['Мастерская', 'У двери', 'Горница'];
  /* место каждого спрайта в своей стене 768×768 вместе с полем под тень: x, y, ширина, высота */
  const BOX = {
    'room-0': [0, 0, 768, 768], 'room-1': [0, 0, 768, 768], 'stove-0': [221.1, 32, 269.9, 538], 'stove-1': [221.1, 32, 269.9, 538], 'stove-2': [221.1, 32, 269.9, 538],
    'stove-3': [220.7, 32, 270.6, 538], 'stove-4': [220.7, 32, 270.6, 538], 'window-0': [520, 83, 252, 295], 'window-1': [512.1, 69.4, 267.8, 308.6],
    'window-2': [515.5, 69.4, 261, 308.6], 'table-0': [429.1, 489.1, 365.7, 294.9], 'table-1': [435.6, 400.8, 352.8, 383.2], 'table-2': [436, 451.6, 352, 332.4],
    'table-3': [436, 451.6, 352, 332.4], 'table-4': [436, 451.6, 352, 332.4], lamp: [437.6, -32, 132.8, 300.6], shelf: [23.3, 236, 203.3, 278.2],
    'shelf-1': [23.3, 236, 203.3, 278.2], 'frame-0': [-8, 66, 266, 172], 'frame-1': [-8, 66, 266, 172], 'frame-2': [-8, 66, 266, 172], 'frame-3': [-8, 66, 266, 172],
    border: [0, 6, 768, 43], cloth: [552, 456, 120, 219.9], samovar: [440.8, 354, 134.3, 180], teapot: [540, 231.3, 132, 122.7], flowers: [642, 196, 112, 158],
    rug: [215, 574, 282, 149], cat: [236, 524, 110.4, 157], 'door-0': [275.4, 148, 249.3, 408], 'door-1': [274.2, 148, 251.6, 408], 'win2-0': [47, 135.4, 176, 187.3],
    'win2-1': [34, 94, 202, 283.9], 'win2-2': [8.6, 94, 252.8, 283.9], plaque: [299, 30, 202, 162], board: [506, 189, 156, 212.4], plates: [522, 44, 228, 160.3],
    herbs: [223, 134, 96, 137.5], clock: [650, 179, 114, 177.3], wheel: [32, 399, 148, 279], spoons: [297, 278, 174, 160.5], chest: [14, 403.7, 238, 218.3],
    bench: [487, 381.7, 282, 240.3], horse: [292, 514.7, 202, 215.3], dolls: [472, 564.8, 136, 125.2], whistle: [572, 594.8, 98, 107.2],
  };
  /* на какой стене предмет; чего здесь нет — на стене 0 */
  const WALL = { 'door-0': 1, 'door-1': 1, 'win2-0': 1, 'win2-1': 1, 'win2-2': 1, plaque: 1, board: 1, plates: 1, herbs: 1, clock: 1, wheel: 1, spoons: 2, chest: 2, bench: 2, horse: 2, dolls: 2, whistle: 2 };
  /* проём рамы панно: сюда встаёт сетка узоров главы 5 × rows */
  const HOLE = { x: 38.1, y: 110.7, w: 172.9, h: 82.2 };
  /* рама без поля под тень: по ней режется золото заказов (три участка слева направо) */
  const FRAME = { x: 18, y: 92, w: 214, h: 120 };
  /* рамы панно глав 2–4 на стене 2: сдвиг той же рамы относительно её места на стене 0 и число рядов */
  const GALLERY = [{ dx: 15, dy: -8, rows: 3 }, { dx: 259, dy: -8, rows: 3 }, { dx: 503, dy: -8, rows: 4 }];
  /* печати мастера висят рядами над полкой: x середины, y середины; сторона знака 30. До пяти печатей — один ряд, больше — два ряда по шесть знаков поменьше */
  const SEALS = [[58, 243], [94, 243], [130, 243], [166, 243], [202, 243]], SEAL_AT = [10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60], SEAL_K = .87, SEAL_UP = 14;
  const sealAt = (i, n) => n <= 5 ? [SEALS[i][0], SEALS[i][1], 1] : [50 + 31 * (i % 6), i < 6 ? 216 : 244, SEAL_K];
  /* стол: 0 верстак, 1 «Дубовый», 2 «Гжель», 3 «Хохлома», 4 «Городец». Дорожка и самовар нарисованы для столов глав; для остальных — сдвиг: дорожка dx, dy, самовар sx, sy */
  const TOP = [{ dx: 0, dy: 46, sx: -8, sy: 42 }, { dx: -6, dy: 22, sx: -14, sy: 18 }, { dx: 0, dy: 0, sx: 0, sy: 0 }, { dx: 0, dy: 0, sx: 0, sy: 0 }, { dx: 0, dy: 0, sx: 0, sy: 0 }];
  /* вид печи по числу ярусов: 0 голая, 1 основание и огонь (№10), 2 «Гжель» (№25), 3 «Хохлома» (№40), 4 готова (№60) */
  const STOVE = [0, 1, 2, 4, 3];
  /* на какой стене виден шаг приложения Д по номеру расклада; чего здесь нет — на стене 0 (№11 даёт дорожку на стене 0 и раму на стене 2) */
  const WALL_AT = { 20: 1, 26: 2, 28: 2, 30: 2, 35: 1, 41: 2, 43: 2, 45: 1, 48: 1, 50: 2, 55: 1, 58: 1 };
  /* украшения за звёзды кампании (WS-09): порог → предмет */
  const DECOR = { star20: 'herbs', star50: 'clock', star90: 'dolls', star140: 'whistle' };
  /* активные места сцены (WS-04): стена, x, y, ширина, высота — без учёта подъёма рамы (lift) */
  const SPOT = { table: [0, 462, 478, 300, 282], panno: [0, 18, 92, 214, 120], shelf: [0, 49, 258, 152, 232], stove: [0, 250, 58, 208, 486], door: [1, 300, 174, 200, 356], board: [1, 532, 215, 104, 161], plaque: [1, 325, 56, 150, 110],
    panno2: [2, 33, 84, 214, 161], panno3: [2, 277, 84, 214, 161], panno4: [2, 521, 84, 214, 202] };
  /* Состояние сцены по пройденным номерам (приложение Д). done(n) — пройден ли расклад n; curtains — 0 нет выбора, 1 льняные, 2 вышитые;
     gold — сколько участков золотой рамы получено за заказы (0…3), orn — выбранный орнамент (0 нет, 1 «Ветви», 2 «Солнце»).
     x.table — выбранный стол (иначе лучший из заработанных), x.seals — число печатей (иначе по пройденным номерам с печатью), x.decor — список полученных украшений за звёзды ('star20'…). */
  const stateOf = (done, curtains = 0, gold = 0, orn = 0, x = {}) => {
    const best = done(60) ? 4 : done(40) ? 3 : done(25) ? 2 : +!!done(10), got = x.decor || [];
    return {
      gold, orn,
      frame: done(1), lamp: done(3), room: +done(5), window: done(5) ? curtains : 0, shelf: done(8) ? (done(38) ? 2 : 1) : 0,
      stove: done(60) ? 4 : done(40) ? 3 : done(25) ? 2 : +!!done(10), table: x.table == null ? best : Math.max(0, Math.min(best, x.table)),
      seals: x.seals == null ? SEAL_AT.filter(n => done(n)).length : Math.max(0, Math.min(SEAL_AT.length, x.seals)),
      cloth: done(11), teapot: done(13), border: done(15), flowers: done(18), plates: done(20), cat: done(23), spoons: done(28), bench: done(30), samovar: done(33),
      win2: done(55) ? 2 : +!!done(35), horse: done(43), door: +!!done(45), wheel: done(48), chest: done(50), rug: done(53), board: done(58),
      fr: [done(11), done(26), done(41)], herbs: got.includes('star20'), clock: got.includes('star50'), dolls: got.includes('star90'), whistle: got.includes('star140'),
    };
  };
  /* какие стены есть у состояния: «Горница» появляется с первой рамой (№11) */
  const walls = st => st.fr && st.fr[0] ? [0, 1, 2] : [0, 1];
  /* на сколько поднята рама панно на стене 0 и опущена полка: место под лишние ряды панно и под второй ряд печатей */
  const lift = (st, rows = 2) => { const grow = (rows - 2) * (HOLE.h / 2), up = Math.min(50, grow * .62); return { grow, up: up + (st.seals > 5 ? SEAL_UP : 0), down: grow - up }; };
  const img = (name, base, extra = '') => { const [x, y, w, h] = BOX[name]; return `<image class="ws-i" href="${base}${name}.webp" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="none"${extra}/>`; };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /* Сцена одной стены. st — из stateOf; o.wall — стена 0…2; o.base — папка спрайтов; o.panno — готовая разметка узоров в проёме рамы стены 0 (в координатах проёма 0…w, 0…h), o.rows — рядов в этом панно (2…4);
     o.pannos — разметка узоров для рам глав 2–4 на стене 2: массив из трёх строк (ряды 3, 3 и 4); o.rank — звание для таблички над дверью (стена 1);
     o.seal — разметка одной печати в квадрате 30×30; o.view — видимая часть сцены (viewBox), o.attrs — атрибуты корня (место и размер внутри другого SVG), o.cls — его класс; o.uid — приставка для id; o.label — подпись для читалки.
     Клетка панно в проёме: ширина HOLE.w / 5, высота HOLE.h / 2. */
  const svg = (st, o = {}) => {
    const base = o.base == null ? 'ws/' : o.base, u = o.uid || 'ws', lit = !!st.lamp, white = !!st.room, wall = o.wall || 0, [fx, fy, fw, fh] = BOX['frame-0'], cut = fy + fh / 2;
    /* Рама панно. Растёт вниз вместе с числом рядов: верх и низ рамы остаются своей толщины, тянется только середина боковин. */
    const one = (n, grow) => { const im = `<image class="ws-i" href="${base}${n}.webp" x="${fx}" y="${fy}" width="${fw}" height="${fh}" preserveAspectRatio="none"/>`, part = (a, b, to, h) => `<svg x="${fx}" y="${to}" width="${fw}" height="${h}" viewBox="${fx} ${a} ${fw} ${b - a}" preserveAspectRatio="none">${im}</svg>`;
      return grow ? part(fy, cut - 2, fy, cut - 2 - fy) + part(cut - 2, cut + 2, cut - 2, grow + 4) + part(cut + 2, fy + fh, cut + 2 + grow, fy + fh - cut - 2) : im; };
    const layer = (cls, body) => body ? `<g class="${cls}">${body}</g>` : '', has = (flag, name) => flag ? img(name, base) : '';
    let body = '', back = '';
    if (wall === 0) {
      /* Золото заказов: без выбранного орнамента золотая рама видна на стольких третях ширины, сколько получено участков (st.gold 0…3);
         выбранный орнамент (st.orn 1 «Ветви», 2 «Солнце») ставит свою раму целиком. Место под лишние ряды: рама поднимается, полка с печатями опускается на остаток. */
      const rows = o.rows || 2, { grow, up, down } = lift(st, rows), gold = Math.max(0, Math.min(3, st.gold || 0)), orn = st.orn === 1 || st.orn === 2 ? st.orn : 0, T = TOP[st.table || 0] || TOP[2];
      const frame = orn ? one('frame-' + (1 + orn), grow) : one('frame-0', grow) + (gold ? `<clipPath id="${u}-gold"><rect x="${fx}" y="${fy}" width="${gold === 3 ? fw : FRAME.x - fx + FRAME.w * gold / 3}" height="${fh + grow}"/></clipPath><g clip-path="url(#${u}-gold)">${one('frame-1', grow)}</g>` : '');
      const n = Math.min(st.seals || 0, SEAL_AT.length), seals = n && o.seal ? Array.from({ length: n }, (_, i) => { const [x, y, k] = sealAt(i, n); return `<g transform="translate(${x - 15 * k} ${y - 15 * k})${k === 1 ? '' : ` scale(${k})`}">${o.seal}</g>`; }).join('') : '';
      back = (st.frame ? `<rect x="${FRAME.x}" y="${FRAME.y - up}" width="${FRAME.w}" height="${FRAME.h + grow}" rx="7" fill="#A87444"/><rect x="${HOLE.x - 3}" y="${HOLE.y - up - 3}" width="${HOLE.w + 6}" height="${HOLE.h + grow + 6}" rx="3" fill="#F4EBDA"/>` : '')
        + `<path d="M268 544V152q0-14 14-14h22V98q0-12 12-12h80q12 0 12 12v40h22q14 0 14 14v392z" fill="#E9DFCB"/><rect x="330" y="228" width="52" height="48" rx="22" fill="#CDBFA6"/>${st.stove ? '<path d="M262 544V404q0-8 8-8h172q8 0 8 8v140z" fill="#5C9457"/>' : ''}<path d="M318 544v-66a38 38 0 0 1 76 0v66z" fill="${st.stove ? '#E98F45' : '#7B6A58'}"/>`
        + `<rect x="556" y="122" width="180" height="218" rx="9" fill="#A87444"/><rect x="574" y="140" width="144" height="182" rx="3" fill="#8FB3D6"/><path d="M646 140v182M574 231h144" stroke="#A87444" stroke-width="8"/><rect x="468" y="556" width="294" height="24" rx="7" fill="#A87444"/><path d="M502 580v160M728 580v160" stroke="#96663A" stroke-width="18" stroke-linecap="round"/>`;
      body = (st.frame ? `<g id="${u}-panno" class="ws-panno" transform="translate(0 ${-up})">${frame}<g transform="translate(${HOLE.x} ${HOLE.y})">${o.panno || ''}</g></g>` : '')
        + (st.shelf ? `<g id="${u}-shelf" class="ws-shelf" transform="translate(0 ${down})">${img(st.shelf === 2 ? 'shelf-1' : 'shelf', base)}${seals}</g>` : '')
        + `<g id="${u}-window" class="ws-window">${img('window-' + (st.window || 0), base)}</g>`
        + layer('ws-sill', has(st.teapot, 'teapot') + has(st.flowers, 'flowers'))
        + `<g id="${u}-stove" class="ws-stove">${img('stove-' + STOVE[st.stove || 0], base)}</g>`
        + layer('ws-floor', has(st.rug, 'rug') + has(st.cat, 'cat'))
        + `<g id="${u}-table" class="ws-table">${img('table-' + (st.table || 0), base)}${st.cloth ? `<g transform="translate(${T.dx} ${T.dy})">${img('cloth', base)}</g>` : ''}${st.samovar ? `<g transform="translate(${T.sx} ${T.sy})">${img('samovar', base)}</g>` : ''}</g>`
        + (lit ? `<g id="${u}-lamp" class="ws-lamp">${img('lamp', base)}</g>` : '');
    } else if (wall === 1) {
      /* звание на табличке: одна или две строки, размер шрифта — по самой длинной */
      const words = String(o.rank || '').trim().split(/\s+/).filter(Boolean), lines = words.length > 1 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : words;
      const fs = lines.length ? Math.min(lines.length > 1 ? 15 : 17, 108 / (Math.max(...lines.map(l => l.length)) * .6)) : 0;
      const rank = lines.map((l, i) => `<text x="400" y="${113 + (i - (lines.length - 1) / 2) * (fs + 2) + fs * .34}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-weight="700" font-size="${fs.toFixed(1)}" fill="#5A3A1C">${esc(l)}</text>`).join('');
      back = '<rect x="300" y="174" width="200" height="356" rx="4" fill="#8A6844"/><rect x="73" y="162" width="124" height="134" rx="6" fill="#A87444"/><rect x="87" y="176" width="96" height="106" rx="2" fill="#8FB3D6"/>';
      body = `<g id="${u}-win2" class="ws-win2">${img('win2-' + (st.win2 || 0), base)}</g>`
        + layer('ws-wall', has(st.herbs, 'herbs') + has(st.plates, 'plates') + has(st.board, 'board') + has(st.clock, 'clock'))
        + `<g id="${u}-plaque" class="ws-plaque">${img('plaque', base)}${rank}</g>`
        + `<g id="${u}-door" class="ws-door">${img('door-' + (st.door || 0), base)}</g>`
        + layer('ws-floor', has(st.wheel, 'wheel'));
    } else {
      const fr = st.fr || [], cell = HOLE.h / 2;
      back = GALLERY.map((g, i) => fr[i] ? `<rect x="${FRAME.x + g.dx}" y="${FRAME.y + g.dy}" width="${FRAME.w}" height="${FRAME.h + (g.rows - 2) * cell}" rx="7" fill="#A87444"/><rect x="${HOLE.x + g.dx - 3}" y="${HOLE.y + g.dy - 3}" width="${HOLE.w + 6}" height="${g.rows * cell + 6}" rx="3" fill="#F4EBDA"/>` : '').join('');
      body = layer('ws-pannos', GALLERY.map((g, i) => fr[i] ? `<g id="${u}-panno${i + 2}" class="ws-panno" transform="translate(${g.dx} ${g.dy})">${one('frame-0', (g.rows - 2) * cell)}<g transform="translate(${HOLE.x} ${HOLE.y})">${(o.pannos || [])[i] || ''}</g></g>` : '').join(''))
        + layer('ws-wall', has(st.spoons, 'spoons'))
        + layer('ws-floor', has(st.chest, 'chest') + has(st.bench, 'bench') + has(st.horse, 'horse') + has(st.dolls, 'dolls') + has(st.whistle, 'whistle'));
    }
    return `<svg class="ws${o.cls ? ' ' + o.cls : ''}" data-wall="${wall}" viewBox="${o.view || `0 0 ${S} ${S}`}"${o.attrs ? ' ' + o.attrs : ''}${o.label ? ` role="img" aria-label="${o.label}"` : ' aria-hidden="true"'}>`
      + '<defs>' + (wall ? '' : `<radialGradient id="${u}-lamp" cx="504" cy="225" r="330" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FFD98A" stop-opacity=".42"/><stop offset=".5" stop-color="#FFC56A" stop-opacity=".13"/><stop offset="1" stop-color="#FFC56A" stop-opacity="0"/></radialGradient>`
        + `<radialGradient id="${u}-fire" cx="356" cy="520" r="210" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FF9A3C" stop-opacity=".38"/><stop offset="1" stop-color="#FF9A3C" stop-opacity="0"/></radialGradient>`)
      + `<radialGradient id="${u}-vig" cx="384" cy="330" r="560" gradientUnits="userSpaceOnUse"><stop offset=".55" stop-color="#1B0F06" stop-opacity="0"/><stop offset="1" stop-color="#1B0F06" stop-opacity="${white ? '.30' : '.42'}"/></radialGradient></defs>`
      /* базовый вид без иллюстраций (WS-06): тёплая стена, дощатый пол и мягкие силуэты главных предметов стены в цветах сцены; иллюстрации ложатся поверх */
      + `<g id="${u}-base" class="ws-base"><rect width="${S}" height="${FLOOR}" fill="${white ? '#F4EBDA' : '#B9AB94'}"/><rect y="${FLOOR * .55}" width="${S}" height="${FLOOR * .45}" fill="#7A5A3A" opacity=".10"/><rect y="${FLOOR}" width="${S}" height="${S - FLOOR}" fill="#BF8A52"/><rect y="${FLOOR - 12}" width="${S}" height="12" fill="#A06F3E"/><path d="M0 ${FLOOR + 74}H${S}M0 ${FLOOR + 156}H${S}" stroke="#96663A" stroke-opacity=".45" stroke-width="3"/>${back}</g>`
      + `<g id="${u}-room" class="ws-room">${img('room-' + (white ? 1 : 0), base)}</g>`
      + layer('ws-border', has(st.border, 'border'))
      + body
      /* свет: без лампы в комнате сумрак, с лампой — тёплое пятно у стола; растопленная печь греет пол перед собой */
      + `<g id="${u}-light" class="ws-light" pointer-events="none">${lit ? (wall ? '' : `<rect width="${S}" height="${S}" fill="url(#${u}-lamp)"/>`) : `<rect width="${S}" height="${S}" fill="#0A1420" opacity=".3"/>`}${st.stove && !wall ? `<rect width="${S}" height="${S}" fill="url(#${u}-fire)"/>` : ''}<rect width="${S}" height="${S}" fill="url(#${u}-vig)"/></g>`
      + '</svg>';
  };
  /* какие файлы нужны состоянию на стене wall: их можно подгрузить заранее */
  const files = (st, wall = 0) => {
    const f = ['room-' + (st.room ? 1 : 0), ...(st.border ? ['border'] : [])], add = (flag, name) => { if (flag) f.push(name); };
    if (!wall) {
      f.push('window-' + (st.window || 0), 'stove-' + STOVE[st.stove || 0], 'table-' + (st.table || 0));
      if (st.frame) f.push(...(st.orn ? ['frame-' + (1 + st.orn)] : st.gold ? ['frame-0', 'frame-1'] : ['frame-0']));
      add(st.shelf, st.shelf === 2 ? 'shelf-1' : 'shelf'); add(st.lamp, 'lamp'); for (const n of ['teapot', 'flowers', 'rug', 'cat', 'cloth', 'samovar']) add(st[n], n);
    } else if (wall === 1) { f.push('win2-' + (st.win2 || 0), 'plaque', 'door-' + (st.door || 0)); for (const n of ['herbs', 'plates', 'board', 'clock', 'wheel']) add(st[n], n); }
    else { add((st.fr || []).some(Boolean), 'frame-0'); for (const n of ['spoons', 'chest', 'bench', 'horse', 'dolls', 'whistle']) add(st[n], n); }
    return f;
  };
  return { S, FLOOR, WALLS, BOX, WALL, HOLE, FRAME, GALLERY, SEALS, SEAL_AT, TOP, STOVE, DECOR, WALL_AT, SPOT, stateOf, walls, lift, svg, files };
})();
/*</ws>*/
export { WS };
