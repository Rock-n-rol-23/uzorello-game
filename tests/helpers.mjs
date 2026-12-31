/* Общие заготовки тестов: ряд, расклад руками, пирамида и плита из 20 плиток. */
export const row = (...xs) => xs.map(x => ({x, y: 0, z: 0}));
export const mk = (faces, pos) => ({form: 'base', tiles: pos.map((p, i) => ({id: i, ...p, face: faces[i]})), solution: []});
const grid = (xs, ys, z) => ys.flatMap(y => xs.map(x => ({x, y, z})));
export const pyramid = () => [...grid([0, 2, 4, 6], [0, 2, 4], 0), ...grid([1, 3, 5], [1, 3], 1), ...grid([2, 4], [2], 2)];
export const slab = () => grid([0, 2, 4, 6, 8], [0, 2, 4, 6], 0);
