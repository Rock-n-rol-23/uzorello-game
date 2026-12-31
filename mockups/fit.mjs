/* «Узорелло»: расчёт экрана. По размеру видимой области решает три вещи:
   какая рамка (вертикальная или с боковыми столбцами), какой вариант формы расклада и какая плитка.
   Это исполняемая часть раздела «Любой экран» из design.md. Проверка: node tiles/mockups/fit.mjs

   W и H — видимая область в CSS-пикселях уже без выреза, полосы жестов и рекламной полосы площадки. */

/* fit:start — этот блок без слова export вставлен в pech.html; проверка ниже следит, чтобы копии совпадали */
export const TILE = { ratio: 1.3, th: .13, min: 40, minTap: 44 };

/* Варианты формы одного расклада. Габарит — настоящие границы выкладки в ширинах плитки:
   со сдвигом верхних слоёв влево и вверх и с толщиной тела справа и снизу.
   7,13 на 6,63 — это 7 столбцов и 5 рядов, 7,13 на 10,53 — 7 столбцов и 8 рядов, если верхние слои не выступают за нижний.
   base обязателен: он помещается с плиткой от 40 на любом поддерживаемом экране.
   tall нужен большим раскладам, чтобы на высоком телефоне поле не занимало меньше половины экрана. */
export const BASE = { w: 7.13, h: 6.63 };
export const SHAPES = { base: BASE, tall: { w: 7.13, h: 10.53 } };

/* Поддерживаемые окна: вертикально от 320 на 484, на боку от 568 на 282 на телефоне и от 568 на 300 на компьютере. */
export const supported = (W, H, phone = true) => (W >= 320 && H >= 484) || (W >= 568 && H >= (phone ? 282 : 300));

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (v, v0, v1, a, b) => a + (b - a) * clamp((v - v0) / (v1 - v0), 0, 1);

/* Рамка: сколько места забирают надписи и кнопки, что остаётся полю.
   Все размеры меняются плавно: при изменении окна на пиксель рамка не прыгает.
   s — вариант формы: столбцы сжимаются ровно настолько, насколько полю не хватает ширины.
   phone — телефон или планшет (у Яндекс Игр deviceInfo.isMobile() или isTablet()).
   slim — вертикальная рамка в компактном виде: шапка 56, низ 132, полка и кнопки помощи двумя рядами (labels: false).
   В низе 132: 7 до полки, места 58, просвет 8, кнопка 47 и 12 до края окна — над панелью браузера кнопки не прилипают. */
export function frames(W, H, s = BASE, phone = true, slim = false) {
  const out = [];
  /* вертикальная: шапка сверху, полка и помощь снизу. От высоты 680 она как в образце 375×812, к высоте 560 сжимается. */
  if (slim) out.push({ frame: 'portrait', labels: false, k: 1, zone: { x: 8, y: 56, w: W - 16, h: H - 188 }, nav: { x: 0, y: 0, w: W, h: 56 }, tools: { x: 0, y: H - 132, w: W, h: 132 } });
  else {
    const k = clamp(Math.min(W / 375, H / 812), 1, 1.5);
    const top = Math.ceil(lerp(H, 560, 680, 52, 70) * k), bottom = Math.ceil(lerp(H, 560, 680, 164, 226) * k), side = 8;
    out.push({ frame: 'portrait', labels: true, k, zone: { x: side, y: top, w: W - 2 * side, h: H - top - bottom },
      nav: { x: 0, y: 0, w: W, h: top }, tools: { x: 0, y: H - bottom, w: W, h: bottom } });
  }
  /* со столбцами: слева номер расклада и меню, справа полка и помощь.
     Образец 1280×720 растёт и сжимается целиком. Когда полю не хватает ширины, столбцы сужаются до наименьшей ширины,
     при которой помещаются подписи (172), и только потом слева остаются одни значки (68), а справа 180.
     На компьютере игра не шире 1,9 высоты (у площадки предел 2); на телефоне предел 2,4: экраны там длиннее. */
  {
    const Wc = Math.min(W, Math.round(H * (phone ? 2.4 : 1.9))), x0 = Math.floor((W - Wc) / 2), k = Math.min(Wc / 1280, H / 720, 2);
    const pad = Math.ceil(Math.max(8, 48 * k * clamp((H - 500) / 220, 0, 1))), gap = Math.ceil(Math.max(12, 24 * k));
    /* сколько ширины остаётся двум столбцам, если поле берёт всю высоту */
    const free = Wc - s.w * Math.floor(H - 2 * pad) / s.h - 2 * gap;
    for (const labels of [true, false]) {
      const minL = labels ? 172 : 68, minR = labels ? 172 : 180;
      const right = Math.ceil(clamp(free / 2, minR, Math.max(minR, 260 * k))), left = Math.ceil(clamp(free - right, minL, Math.max(minL, 260 * k)));
      out.push({ frame: 'wide', labels, k, zone: { x: x0 + left + gap, y: pad, w: Wc - left - right - 2 * gap, h: H - 2 * pad },
        nav: { x: x0, y: 0, w: left, h: H }, tools: { x: x0 + Wc - right, y: 0, w: right, h: H } });
    }
  }
  return out;
}

/* Плитка для одного варианта формы: берётся рамка, в которой плитка крупнее.
   Столбцы с подписями предпочтительнее столбцов со значками, пока плитка из-за них меньше не более чем на 5% (плитка со значками до 52)
   или на 15% (от 92): мелкой плитке важнее размер, крупной важнее подписи.
   keep — рамка, которая сейчас на экране ({ frame, labels }). Она держится, пока другая не станет лучше на 3%:
   без этого запаса рамка мигала бы, когда окно плавно меняют около границы. При первом расчёте keep не передаётся.
   Компактный вид включается при высоте до 720 и держится до 760. slim: false — считать, как до его появления. */
export function fitShape(W, H, s, phone = true, keep = null, slim = true) {
  const [P, F, I] = frames(W, H, s, phone, slim && H <= (keep && keep.frame === 'portrait' && !keep.labels ? 760 : 720)).map(f => {
    const raw = f.zone.w > 0 && f.zone.h > 0 ? Math.max(1, Math.min(Math.floor(f.zone.w) / s.w, Math.floor(f.zone.h) / s.h)) : 1, T = Math.floor(raw);
    const w = Math.ceil(s.w * T), h = Math.ceil(s.h * T);
    return { ...f, T, raw, small: T < TILE.min, area: w * h, board: { x: Math.floor(f.zone.x + (f.zone.w - w) / 2), y: Math.floor(f.zone.y + (f.zone.h - h) / 2), w, h } };
  });
  const HOLD = .03, inWide = keep && keep.frame === 'wide';
  /* столбцы: с подписями или со значками */
  const tol = lerp(I.raw, 52, 92, .05, .15) + (inWide ? (keep.labels ? HOLD : -HOLD) : 0);
  const wide = F.raw >= (1 - tol) * I.raw ? F : I;
  /* вертикальная рамка или столбцы: сравнивается с лучшим, что могут дать столбцы, а потом уже решается, с подписями они или нет */
  const bias = keep ? (keep.frame === 'portrait' ? 1 - HOLD : 1 + HOLD) : 1;
  const pick = P.raw >= Math.max(F.raw, I.raw) * bias ? P : wide;
  /* гарантия важнее предпочтений: рамка с плиткой меньше 40 не берётся, если есть рамка с плиткой от 40 */
  if (pick.small) { const ok = [P, F, I].filter(f => !f.small); if (ok.length) return ok.reduce((a, b) => (b.raw > a.raw ? b : a)); }
  return pick;
}

/* Вариант формы выбирается в начале расклада: самое большое поле среди вариантов,
   у которых плитка не меньше 40 и не меньше 0,9 от самой крупной возможной. Посреди расклада вариант не меняется. */
export function fit(W, H, shapes = SHAPES, phone = true, slim = true) {
  const all = Object.entries(shapes).map(([shape, s]) => ({ shape, ...fitShape(W, H, s, phone, null, slim) }));
  const Tmax = Math.max(...all.map(r => r.T)), ok = all.filter(r => r.T >= TILE.min && r.T >= .9 * Tmax);
  return ok.length ? ok.reduce((a, b) => (b.area > a.area ? b : a)) : all.reduce((a, b) => (b.T > a.T ? b : a));
}

/* fit:end */

/* ---------- проверка ---------- */
export const MATRIX = [
  ['телефон вертикально', [[320, 484], [320, 568], [360, 560], [360, 640], [375, 548], [375, 667], [360, 800], [390, 844], [412, 915], [430, 932]]],
  ['телефон на боку', [[568, 282], [568, 320], [640, 300], [640, 360], [667, 375], [740, 340], [844, 390], [932, 430]]],
  ['планшет и почти квадратные окна', [[768, 1024], [1024, 768], [820, 1180], [1180, 820], [620, 620], [800, 600], [1000, 1000]]],
  /* 1024×720 и 1280×576 — проверка площадки: окно 16:9, сжатое на 20% по каждой оси */
  ['компьютер', [[1024, 600], [1024, 720], [1280, 576], [1280, 720], [1366, 768], [1536, 864], [1920, 1080], [2560, 1080], [3440, 1440], [2560, 1440]]],
];

if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  let bad = 0;
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const pct = v => Math.round(v * 100) + '%';
  const name = r => (r.frame === 'portrait' ? 'вертикальная' : r.labels ? 'столбцы' : 'столбцы, значки');
  const check = (r, W, H) => {
    const e = [];
    if (r.small) e.push('плитка меньше 40');
    if (hit(r.board, r.nav) || hit(r.board, r.tools)) e.push('поле заходит на рамку');
    if (r.board.x < 0 || r.board.y < 0 || r.board.x + r.board.w > W || r.board.y + r.board.h > H) e.push('поле выходит за экран');
    return e;
  };
  for (const [group, list] of MATRIX) {
    console.log('\n' + group + '\n  экран        рамка             форма  плитка    поле: доля экрана, высоты   только общая форма');
    for (const [W, H] of list) {
      const phone = group !== 'компьютер';
      const r = fit(W, H, SHAPES, phone), b = fit(W, H, { base: BASE }, phone), errs = [...check(b, W, H), ...(r.shape === 'base' ? [] : check(r, W, H))];
      bad += errs.length;
      console.log(`  ${(W + '×' + H).padEnd(12)} ${name(r).padEnd(17)} ${r.shape.padEnd(6)} ${(r.T + '×' + Math.floor(r.T * TILE.ratio)).padEnd(9)} ${pct(r.area / (W * H)).padEnd(4)} ${pct(r.board.h / H).padEnd(21)} ${b.T}, ${pct(b.area / (W * H))}${errs.length ? '   НЕ ВЫДЕРЖАНО: ' + errs.join(', ') : ''}`);
    }
  }

  /* зона нажатия: свободная плитка рядом со стопкой видна на 0,957 ширины (верхний слой сдвинут влево на 0,043).
     От 44 она при плитке от 46; в самых маленьких окнах зона равна видимой части плитки. */
  {
    const vis = T => Math.floor(T * .957 * 10) / 10, small = [];
    for (const [group, list] of MATRIX) for (const [W, H] of list) { const r = fit(W, H, SHAPES, group !== 'компьютер'); if (vis(r.T) < TILE.minTap) small.push(`${W}×${H}: ${String(vis(r.T)).replace('.', ',')}`); }
    console.log(`\nВидимая ширина свободной плитки рядом со стопкой меньше ${TILE.minTap} на ${small.length} из названных экранов: ${small.join('; ') || 'нет'}.`);
  }

  /* сплошной перебор: каждое поддерживаемое окно от 320×282 до 2600×1500, для телефона и для компьютера, для обеих форм.
     Каждое окно считается трижды: с нуля, при росте окна по ширине и при росте по высоте (рамка помнит прежнее состояние). */
  for (const phone of [true, false]) for (const [sname, shape] of Object.entries(SHAPES)) {
    let n = 0, worst = { T: 1e9 }, fails = [], jump = { r: 1 }, above = null, flips = { n: 0 }, near = { d: 1e9 };
    const colKeep = new Array(2601).fill(null), colFlips = new Array(2601).fill(0), colLast = new Array(2601).fill(null);
    const id = r => r.frame + r.labels;
    for (let H = 282; H <= 1500; H++) {
      const row = new Array(2601).fill(null);
      let keep = null, rowFlips = 0, last = null;
      for (let W = 320; W <= 2600; W++) {
        if (!supported(W, H, phone)) { keep = null; colKeep[W] = null; continue; }
        const r = fitShape(W, H, shape, phone), a = fitShape(W, H, shape, phone, keep), b = fitShape(W, H, shape, phone, colKeep[W]); n++; row[W] = r.T;
        for (const x of [r, a, b]) {
          if (x.T < worst.T) worst = { T: x.T, W, H };
          const e = check(x, W, H).filter(t => sname === 'base' || t !== 'плитка меньше 40');
          if (e.length) { bad++; if (fails.length < 5) fails.push(`${W}×${H}: ${e.join(', ')} (плитка ${x.T})`); }
        }
        /* мигание: как часто меняется рамка, когда окно растёт */
        if (keep && id(a) !== id(keep)) { rowFlips++; if (last !== null && W - last < near.d) near = { d: W - last, at: `${W}×${H}` }; last = W; }
        if (colKeep[W] && id(b) !== id(colKeep[W])) { colFlips[W]++; if (colLast[W] !== null && H - colLast[W] < near.d) near = { d: H - colLast[W], at: `${W}×${H}` }; colLast[W] = H; }
        keep = a; colKeep[W] = b;
        /* скачок: насколько плитка меняется, когда окно меняется на пиксель по ширине или по высоте */
        for (const p of [row[W - 1], above && above[W]]) {
          if (!p) continue;
          const ratio = Math.min(r.T, p) / Math.max(r.T, p);
          if (ratio < jump.r) jump = { r: ratio, W, H, a: p, b: r.T };
        }
      }
      above = row;
      if (rowFlips > flips.n) flips = { n: rowFlips, at: 'высота ' + H };
    }
    colFlips.forEach((c, W) => { if (c > flips.n) flips = { n: c, at: 'ширина ' + W }; });
    console.log(`\nСплошной перебор, ${phone ? 'телефон' : 'компьютер'}, форма ${sname}: ${n} окон, наименьшая плитка ${worst.T} на ${worst.W}×${worst.H}; худший скачок ${pct(1 - jump.r)} (${jump.a} и ${jump.b} около ${jump.W}×${jump.H}).`);
    console.log(`  рамка меняется при росте окна не больше ${flips.n} раз (${flips.at}); между двумя сменами не меньше ${near.d} пикселей (${near.at}).`);
    if (near.d < 24) { bad++; console.log('  НЕ ВЫДЕРЖАНО: рамка мигает, смены ближе 24 пикселей'); }
    if (jump.r < .8) { bad++; console.log('  НЕ ВЫДЕРЖАНО: скачок больше 20%'); }
    for (const f of fails) console.log('  НЕ ВЫДЕРЖАНО: ' + f);
  }

  /* образец pech.html считает экран той же копией расчёта */
  {
    const fs = await import('node:fs'), url = await import('node:url');
    const cut = x => x.split('/* fit:start')[1].split('/* fit:end */')[0].replace(/^[^\n]*\n/, '').replace(/^export /gm, '').trim();
    const here = cut(fs.readFileSync(url.fileURLToPath(import.meta.url), 'utf8')), page = cut(fs.readFileSync(url.fileURLToPath(new URL('./pech.html', import.meta.url)), 'utf8'));
    if (here !== page) { bad++; console.log('\nНЕ ВЫДЕРЖАНО: расчёт в pech.html отличается от fit.mjs'); } else console.log('\nРасчёт в pech.html совпадает с fit.mjs.');
  }

  /* поворот посреди расклада: вариант формы не меняется, поле вписывается как есть */
  console.log('\nПоворот посреди расклада (вариант формы остаётся прежним):');
  for (const [W, H, shape] of [[844, 390, 'tall'], [640, 360, 'tall'], [568, 320, 'tall'], [390, 844, 'base'], [320, 568, 'base'], [568, 320, 'base']]) {
    const r = fitShape(W, H, SHAPES[shape]);
    console.log(`  ${shape} на ${W}×${H}: плитка ${r.T}${r.small ? ', меньше 40' : ''}`);
  }
  console.log(bad ? `\nНЕ ВЫДЕРЖАНО: ${bad}` : '\nВыдержано: в каждом поддерживаемом окне общая форма даёт плитку от 40, поле не заходит на рамку, плитка не прыгает больше чем на 20%, рамка не мигает.');
  process.exit(bad ? 1 : 0);
}
