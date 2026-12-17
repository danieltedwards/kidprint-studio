import Module from '../node_modules/manifold-3d/manifold.js';
import fs from 'fs';
import { initShapes } from '../src/shapes.js';
import { initScene, combine, newObject, meshArrays } from '../src/scene.js';
import { slice } from '../src/slicer.js';
const wasm = await Module({ wasmBinary: fs.readFileSync(new URL('../node_modules/manifold-3d/manifold.wasm', import.meta.url)) });
wasm.setup(); initShapes(wasm); initScene(wasm);
const objs = [
  newObject('box', { params: { w: 50, d: 20, h: 4, round: 3 }, pos: [0, 0, 2] }),
  newObject('text', { params: { text: 'MIA', size: 12, h: 3 }, pos: [3, 0, 5.5] }),
  newObject('cylinder', { params: { dia: 5, h: 10 }, pos: [-20, 0, 2], hole: true }),
  newObject('gear', { params: { teeth: 15, toothSize: 2, h: 6, hole: 5 }, pos: [0, 40, 3] }),
];
let t = Date.now();
const man = combine(objs);
console.log('combine ms', Date.now() - t, 'vol', man.volume().toFixed(1));
const mesh = meshArrays(man);
t = Date.now();
const r = slice(wasm, mesh, { quality: 'normal' });
console.log('slice ms', Date.now() - t, r.stats, r.warnings);
fs.writeFileSync('/tmp/test.gcode', r.gcode);
// sanity: all XY in bed, Z increasing, E sane
let maxX = 0, maxY = 0, minX = 999, minY = 999, lastZ = 0, bad = 0;
for (const l of r.gcode.split('\n')) {
  const mx = l.match(/X([\d.-]+)/), my = l.match(/Y([\d.-]+)/), mz = l.match(/^G0 Z([\d.]+)/);
  if (mx) { maxX = Math.max(maxX, +mx[1]); minX = Math.min(minX, +mx[1]); }
  if (my) { maxY = Math.max(maxY, +my[1]); minY = Math.min(minY, +my[1]); }
  if (mz) { if (+mz[1] < lastZ) bad++; lastZ = +mz[1]; }
}
console.log({ minX, maxX, minY, maxY, lastZ, bad, lines: r.gcode.split('\n').length });
const pick = [0, 5, 18, 22, 33];
fs.writeFileSync('/tmp/layers.json', JSON.stringify(pick.map(i => Array.from(r.layers[i].segs))));
