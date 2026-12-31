/* Копии правил игры по ключу версии (SV-04). Список разрешённых — pure/registry.json; чего в нём нет, того сервер не знает.
   Копии пишет tools/receiver/build-pure.mjs. Модуль версии загружается один раз на экземпляр функции. */
import {readFileSync} from 'node:fs';

export function pureLoader(dir = new URL('./pure/', import.meta.url)) {
  let reg = null;
  const loaded = new Map();
  return async key => {
    reg ??= JSON.parse(readFileSync(new URL('registry.json', dir), 'utf8'));
    if (typeof key !== 'string' || !Object.hasOwn(reg, key)) return null;
    if (!loaded.has(key)) loaded.set(key, import(new URL(key + '.mjs', dir).href).then(m => m.PURE));
    return loaded.get(key);
  };
}
