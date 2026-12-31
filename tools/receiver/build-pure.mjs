/* Копия правил игры для сервера рейтинга (SV-04): вырезает блок между метками pure из index.html
   и кладёт его модулем в tools/receiver/yc/pure/<ключ версии>.mjs, рядом ведёт реестр registry.json.

     node tools/receiver/build-pure.mjs            записать копию нынешней версии и обновить реестр
     node tools/receiver/build-pure.mjs --check    ничего не писать; код 1, если копия нынешней версии устарела

   Ключ версии — r<правила>g<генератор>m<карта>o<заказ>a<рисунки>. Пока ключ тот же, копия заменяется: начатые партии
   новая сборка обязана доигрывать сама, значит и их журналы она проигрывает. Сменился ключ — прежняя копия остаётся,
   и сервер принимает обе версии, пока старую не убрать из реестра руками. */
import {readFileSync, writeFileSync, mkdirSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

export const DIR = new URL('./yc/pure/', import.meta.url), REGISTRY = new URL('registry.json', DIR);

export const keyOf = P => 'r' + P.RULES_V + 'g' + P.GEN + 'm' + P.MAP_V + 'o' + P.ORD_V + 'a' + P.ART_V;
export function cut(html) {
  const m = html.match(/\/\*<pure>\*\/([\s\S]*?)\/\*<\/pure>\*\//);
  if (!m) throw new Error('в index.html нет блока между /*<pure>*/ и /*</pure>*/');
  const body = m[1].trim() + '\n', P = new Function(body + ';return PURE;')();
  return {body, key: keyOf(P), sha: createHash('sha256').update(body).digest('hex')};
}
export const moduleText = ({body, key, sha}) => '/* Сгенерировано tools/receiver/build-pure.mjs из index.html. Руками не править. */\n' + body + 'export { PURE };\nexport const KEY = ' + JSON.stringify(key) + ', SHA = ' + JSON.stringify(sha) + ';\n';
export const readRegistry = () => (existsSync(REGISTRY) ? JSON.parse(readFileSync(REGISTRY, 'utf8')) : {});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const part = cut(readFileSync(new URL('../../index.html', import.meta.url), 'utf8')), reg = readRegistry(), was = reg[part.key];
  if (process.argv.includes('--check')) {
    if (was && was.sha === part.sha) console.log('копия ' + part.key + ' совпадает с index.html');
    else { console.error('копия ' + part.key + (was ? ' устарела' : ' не записана') + ': node tools/receiver/build-pure.mjs'); process.exit(1); }
  } else {
    mkdirSync(DIR, {recursive: true});
    writeFileSync(new URL(part.key + '.mjs', DIR), moduleText(part));
    const next = Object.fromEntries(Object.entries({...reg, [part.key]: {sha: part.sha}}).sort(([a], [b]) => (a < b ? -1 : 1)));
    writeFileSync(REGISTRY, JSON.stringify(next, null, 2) + '\n');
    console.log((was ? (was.sha === part.sha ? 'без изменений: ' : 'заменена: ') : 'добавлена: ') + part.key + ', версий в реестре: ' + Object.keys(next).length);
  }
}
