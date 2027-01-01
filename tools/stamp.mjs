/* Страница для GitHub Pages из index.html игры (и файл рейтинга rate.js рядом с ней). В исходные файлы ничего из этого не попадает.
   - убирает отладочные блоки, блоки площадок (pf: слой SDK, видео за помощь, показы и облачная запись нужны только в сборках
     tools/build-*.mjs, на странице для сети вместо них стоят заглушки), блоки счётчика (ym: включается ключом сборки площадки), все комментарии (в них наши планы и решения, а репозиторий публичный) и отступы строк;
   - вписывает <meta name="tiles-build"> с коммитом и временем: номер виден в карточке «Настройки»;
   - вписывает заголовок, описание и картинку для превью ссылки в мессенджерах, значки и запрет индексации (это пробная версия);
   - добавляет самообновление: при открытии и возврате во вкладку страница спрашивает сайт мимо кеша, какая сборка там лежит,
     и если другая — перезагружается (GitHub Pages держит копию в браузере до 10 минут). Партия сохраняется, поэтому игрок ничего не теряет.
     Не больше одной перезагрузки на каждую сборку за сеанс. */
export const ADS_OK = /(?:посмотреть|смотреть|посмотрите|после|без|за просмотр) реклам[ыу](?![а-яё])|короткий рекламный ролик|(?:отключить рекламу|реклама) между раскладами/gi;
export const LEAK = /\/\*|\*\/|<!--|.*(?:план[аеуы]? \d|реклам|Яндекс|израз[ец]).*/i;
/* Файл рейтинга rate.js лежит рядом со страницей и чистится так же: без комментариев и служебных слов. В него вписывается сборка,
   для которой он выложен: страница другой сборки файл не берёт (см. начало rate.js) */
export function stampRate(js, {sha}) {
  if (js.split("const FOR = '';").length !== 2) throw new Error('в файле рейтинга нет места для отметки сборки');
  const out = js.replace(/[ \t]*\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n+/g, '\n').replace(/^\n+/, '').replace(/\n[ \t]+/g, '\n');
  const leak = out.replace(ADS_OK, '').match(LEAK);
  if (leak) throw new Error('в файл рейтинга попало лишнее: ' + leak[0].slice(0, 120));
  if (/__tiles|<\/?debug>/.test(out)) throw new Error('в файле рейтинга остался отладочный код');
  return out.replace("const FOR = '';", () => `const FOR = '${sha}';`);
}
export function stampPage(html, {sha, stamp, url, title, text}) {
  /* в коде игры есть свои <title> внутри SVG, поэтому заголовок страницы ищется до стилей; replace ниже берёт первое вхождение */
  if (!/<title>[^<]*<\/title>[\s\S]*<style>/.test(html)) throw new Error('в странице нет заголовка: некуда вписать отметку сборки');
  if (html.split('</body>').length !== 2) throw new Error('в странице должен быть ровно один </body>');
  /* в коде игры «/*» встречается только в начале комментария: это проверяет тест, который сравнивает поведение до и после */
  /* отступы в начале строк тоже уходят: строк, продолжающихся на следующей строке, в коде игры нет (шаблонные строки — в одну строку, это проверяет тест) */
  const page = html.replace(/\/\*<(debug|pf|ym)>\*\/[\s\S]*?\/\*<\/\1>\*\//g, '').replace(/[ \t]*\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n+/g, '\n');
  /* Слово «реклама» в честном тексте для игрока допустимо: «Смотреть рекламу», «без рекламы», «после рекламы», «короткий рекламный ролик»,
     «Отключить рекламу между раскладами». Проверка сначала убирает
     такие обороты, а всё остальное с этим корнем (рекламный блок, сеть, план показов) по-прежнему считает служебной заметкой */
  const leak = page.replace(ADS_OK, '').match(LEAK);
  if (leak) throw new Error('в страницу попало лишнее: ' + leak[0].slice(0, 120));
  if (/__tiles|<\/?debug>|YaGames\.init|getPlayer/.test(page)) throw new Error('в странице остался отладочный код или слой площадки');
  const head = `
<meta name="tiles-build" content="${sha} ${stamp}">
<meta name="robots" content="noindex">
<meta name="description" content="${text}">
<meta name="theme-color" content="#1F4034">
<link rel="icon" type="image/png" href="icon-192.png">
<link rel="apple-touch-icon" href="icon-180.png">
<meta property="og:type" content="website">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${text}">
<meta property="og:image" content="${url}share.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">`;
  const tail = `<script>(function(){
var cur='${sha}';
function check(){
  fetch(location.pathname+'?build-check='+Date.now(),{cache:'no-store'}).then(function(r){return r.ok?r.text():''}).then(function(t){
    var m=t.match(/name="tiles-build" content="(\\w+)/);if(!m||m[1]===cur)return;
    var key='tiles-reloaded-'+m[1];try{if(sessionStorage.getItem(key))return;sessionStorage.setItem(key,'1');}catch(e){return;}
    fetch(location.href,{cache:'reload'}).catch(function(){}).then(function(){location.reload();});
  }).catch(function(){});
}
check();document.addEventListener('visibilitychange',function(){if(!document.hidden)check();});
})();</script>
`;
  return page.replace('</title>', () => '</title>' + head).replace('</body>', () => tail + '</body>').replace(/\n[ \t]+/g, '\n');
}
