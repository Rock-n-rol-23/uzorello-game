/* Вынимает из index.html блок расчётной логики между метками pure и отдаёт его тестам.
   Блок не обращается ни к чему снаружи себя, поэтому исполняется здесь без браузера. */
import {readFileSync} from 'node:fs';

const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const m = src.match(/\/\*<pure>\*\/([\s\S]*?)\/\*<\/pure>\*\//);
if (!m) throw new Error('в index.html нет блока между /*<pure>*/ и /*</pure>*/');
export const PURE = new Function(m[1] + ';return PURE;')();
